import { APIError } from "better-auth/api";
import { and, count, desc, eq, inArray } from "drizzle-orm";
import Stripe from "stripe";

import {
  ENTITLED_STATUSES,
  getPrepaidBalanceNanos,
  hasInFlightAutoRefill,
  NANOS_PER_CENT,
  readAutoRefillConfig,
  reservePrepaidTopUp,
  saveAutoRefillConfig,
  TOP_UP_METADATA_KEY,
  type TopUpDetails,
} from "#lib/server/billing/ledger.ts";
import type { Db } from "#lib/server/db/index.ts";
import {
  creditEntry,
  member,
  organization,
  stripeWebhookEvent,
  subscription,
} from "#lib/server/db/schema.ts";

function stripeId(
  value: string | { id: string } | null | undefined,
): string | null {
  if (!value) return null;
  return typeof value === "string" ? value : value.id;
}

/**
 * Enforces Texfolia plan rules on Better Auth's `/subscription/upgrade` route.
 * Every workspace (personal 1-member or team) is an organization.
 */
export function assertBillingScope(ctx: {
  path?: string;
  body?: {
    plan?: unknown;
    customerType?: unknown;
    annual?: unknown;
    seats?: unknown;
  };
}) {
  if (ctx.path !== "/subscription/upgrade") return;
  const { plan, customerType, annual, seats } = ctx.body ?? {};
  if (
    (plan !== "pro" && plan !== "team") ||
    customerType !== "organization" ||
    annual ||
    (plan === "pro" && seats !== undefined && seats !== 1)
  ) {
    throw new APIError("BAD_REQUEST", {
      message:
        "Choose Pro for a personal workspace or Team for a shared organization. Plans are billed monthly; Team seats follow organization membership.",
    });
  }
}

export async function ensureOrganizationStripeCustomer(
  db: Db,
  stripe: Pick<Stripe, "customers">,
  opts: { organizationId: string; name: string; email: string },
): Promise<string> {
  const [org] = await db
    .select({ stripeCustomerId: organization.stripeCustomerId })
    .from(organization)
    .where(eq(organization.id, opts.organizationId))
    .limit(1);
  if (org?.stripeCustomerId) return org.stripeCustomerId;

  const customer = await stripe.customers.create({
    name: opts.name,
    email: opts.email,
    metadata: {
      organizationId: opts.organizationId,
      customerType: "organization",
    },
  });
  await db
    .update(organization)
    .set({ stripeCustomerId: customer.id })
    .where(eq(organization.id, opts.organizationId));
  return customer.id;
}

export async function startPrepaidTopUpCheckout(
  db: Db,
  stripe: Stripe,
  opts: {
    organizationId: string;
    email: string;
    name: string;
    amountCents: number;
    savePaymentMethod: boolean;
    origin: string;
  },
) {
  const stripeCustomerId = await ensureOrganizationStripeCustomer(db, stripe, {
    organizationId: opts.organizationId,
    name: opts.name,
    email: opts.email,
  });

  const { entry } = await reservePrepaidTopUp(db, {
    organizationId: opts.organizationId,
    amountCents: opts.amountCents,
    auto: false,
    savePaymentMethod: opts.savePaymentMethod,
    stripeCustomerId,
  });

  const returnUrl = new URL("/settings/billing", opts.origin);
  returnUrl.searchParams.set("organizationId", opts.organizationId);
  const successUrl = new URL(returnUrl);
  successUrl.searchParams.set("topUp", entry.id);

  const session = await stripe.checkout.sessions.create({
    customer: stripeCustomerId,
    mode: "payment",
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: opts.amountCents,
          product_data: { name: "Texfolia prepaid credit" },
        },
      },
    ],
    success_url: successUrl.href,
    cancel_url: returnUrl.href,
    metadata: { [TOP_UP_METADATA_KEY]: entry.id },
    payment_intent_data: {
      metadata: { [TOP_UP_METADATA_KEY]: entry.id },
      ...(opts.savePaymentMethod
        ? { setup_future_usage: "off_session" as const }
        : {}),
    },
  });

  return { topUpId: entry.id, url: session.url };
}

export async function syncOrganizationSeats(
  db: Db,
  stripe: Pick<Stripe, "subscriptions">,
  organizationId: string,
  teamPriceId: string,
): Promise<{ members: number; outcome: "in_sync" | "repaired" | "skipped" }> {
  const [sub] = await db
    .select()
    .from(subscription)
    .where(
      and(
        eq(subscription.referenceId, organizationId),
        eq(subscription.plan, "team"),
        inArray(subscription.status, [...ENTITLED_STATUSES]),
      ),
    )
    .orderBy(desc(subscription.periodEnd))
    .limit(1);

  if (!sub?.stripeSubscriptionId) return { members: 0, outcome: "skipped" };

  const [memberCountRow] = await db
    .select({ total: count() })
    .from(member)
    .where(eq(member.organizationId, organizationId));
  const members = Math.max(1, Number(memberCountRow?.total ?? 1));

  const remote = await stripe.subscriptions.retrieve(sub.stripeSubscriptionId);
  if (!(ENTITLED_STATUSES as readonly string[]).includes(remote.status)) {
    return { members, outcome: "skipped" };
  }

  const item = remote.items.data.find((i) => i.price.id === teamPriceId);
  if (!item) {
    throw new Error(
      "Team subscription has no item matching STRIPE_TEAM_PRICE_ID",
    );
  }

  const stripeDrift = (item.quantity ?? 0) !== members;
  const storedDrift = (sub.seats ?? 0) !== members;
  if (!stripeDrift && !storedDrift) return { members, outcome: "in_sync" };

  if (stripeDrift) {
    await stripe.subscriptions.update(remote.id, {
      items: [{ id: item.id, quantity: members }],
      proration_behavior: "create_prorations",
    });
  }

  await db
    .update(subscription)
    .set({ seats: members })
    .where(eq(subscription.id, sub.id));
  return { members, outcome: "repaired" };
}

export async function runAutoRefillIfDue(
  db: Db,
  stripe: Pick<Stripe, "paymentIntents">,
  opts: { organizationId: string; stripeCustomerId: string },
): Promise<{ triggered: boolean; topUpId?: string; status?: string }> {
  const config = await readAutoRefillConfig(db, opts.organizationId);
  if (!config.enabled || !config.paymentMethod) return { triggered: false };

  const balanceNanos = await getPrepaidBalanceNanos(db, opts.organizationId);
  if (balanceNanos >= BigInt(config.thresholdCents) * NANOS_PER_CENT) {
    return { triggered: false };
  }

  // Prevent concurrent duplicate auto-refills while one is already in flight.
  if (await hasInFlightAutoRefill(db, opts.organizationId)) {
    return { triggered: false };
  }

  const { entry } = await reservePrepaidTopUp(db, {
    organizationId: opts.organizationId,
    amountCents: config.amountCents,
    auto: true,
    savePaymentMethod: false,
    stripeCustomerId: opts.stripeCustomerId,
    paymentMethod: config.paymentMethod,
  });

  const intent = await stripe.paymentIntents.create(
    {
      amount: config.amountCents,
      currency: "usd",
      customer: opts.stripeCustomerId,
      payment_method: config.paymentMethod,
      off_session: true,
      confirm: true,
      metadata: { [TOP_UP_METADATA_KEY]: entry.id },
    },
    { idempotencyKey: `texfolia-auto-refill:${entry.id}` },
  );

  if (intent.status === "succeeded") {
    await settlePaymentIntentTopUp(db, intent);
  }
  return { triggered: true, topUpId: entry.id, status: intent.status };
}

export async function settlePaymentIntentTopUp(
  db: Db,
  intent: Stripe.PaymentIntent,
) {
  const topUpId = intent.metadata?.[TOP_UP_METADATA_KEY];
  if (!topUpId || intent.status !== "succeeded") return;

  const [entry] = await db
    .select()
    .from(creditEntry)
    .where(eq(creditEntry.id, topUpId))
    .limit(1);
  if (!entry || entry.state === "settled") return;

  const details = (entry.details ?? {}) as Partial<TopUpDetails>;
  if (
    details.amountCents !== intent.amount_received ||
    intent.currency !== "usd" ||
    stripeId(intent.customer) !== details.stripeCustomerId
  ) {
    throw new Error("Prepaid payment does not match reserved top-up");
  }

  const amountNanos = BigInt(details.amountCents) * NANOS_PER_CENT;
  const updated = await db
    .update(creditEntry)
    .set({
      state: "settled",
      amountNanos,
      details: { ...details, paymentIntentId: intent.id },
    })
    .where(and(eq(creditEntry.id, topUpId), eq(creditEntry.state, "pending")))
    .returning({ id: creditEntry.id });

  if (updated.length === 0) return;

  if (intent.setup_future_usage === "off_session") {
    const pm = stripeId(intent.payment_method);
    if (pm) {
      await saveAutoRefillConfig(db, entry.accountId, {
        paymentMethod: pm,
        lastError: null,
      });
    }
  }
}

/**
 * Handles prepaid credit ledger events forwarded by Better Auth's Stripe
 * plugin `onEvent` callback. Subscription lifecycle events are owned directly
 * by `@better-auth/stripe`.
 */
export async function handleStripeCreditEvent(db: Db, event: Stripe.Event) {
  if (event.id) {
    const inserted = await db
      .insert(stripeWebhookEvent)
      .values({ eventId: event.id, type: event.type })
      .onConflictDoNothing()
      .returning({ eventId: stripeWebhookEvent.eventId });
    if (inserted.length === 0) return;
  }

  switch (event.type) {
    case "payment_intent.succeeded": {
      await settlePaymentIntentTopUp(
        db,
        event.data.object as Stripe.PaymentIntent,
      );
      break;
    }

    case "payment_intent.payment_failed": {
      const intent = event.data.object as Stripe.PaymentIntent;
      const topUpId = intent.metadata?.[TOP_UP_METADATA_KEY];
      if (!topUpId) break;
      const [entry] = await db
        .select()
        .from(creditEntry)
        .where(eq(creditEntry.id, topUpId))
        .limit(1);
      if (!entry) break;
      await db
        .update(creditEntry)
        .set({ state: "failed" })
        .where(eq(creditEntry.id, topUpId));
      const details = (entry.details ?? {}) as Partial<TopUpDetails>;
      if (details.auto) {
        await saveAutoRefillConfig(db, entry.accountId, {
          enabled: false,
          lastError:
            "Auto-refill payment failed. Update your card or add credit manually.",
        });
      }
      break;
    }

    case "charge.refunded": {
      const charge = event.data.object as Stripe.Charge;
      const topUpId = charge.metadata?.[TOP_UP_METADATA_KEY];
      if (!topUpId || !charge.amount_refunded) break;
      const [entry] = await db
        .select()
        .from(creditEntry)
        .where(eq(creditEntry.id, topUpId))
        .limit(1);
      if (!entry) break;

      // Stripe reports cumulative `amount_refunded` on the Charge; only deduct
      // the incremental delta not yet recorded in the ledger.
      const existingRefunds = await db
        .select({
          amountNanos: creditEntry.amountNanos,
          details: creditEntry.details,
        })
        .from(creditEntry)
        .where(
          and(
            eq(creditEntry.accountId, entry.accountId),
            eq(creditEntry.kind, "refund"),
            eq(creditEntry.state, "settled"),
          ),
        );
      let alreadyRefundedNanos = 0n;
      for (const r of existingRefunds) {
        if (
          (r.details as { chargeId?: string } | null)?.chargeId === charge.id
        ) {
          alreadyRefundedNanos += -r.amountNanos;
        }
      }
      const targetRefundedNanos =
        BigInt(charge.amount_refunded) * NANOS_PER_CENT;
      const deltaNanos = targetRefundedNanos - alreadyRefundedNanos;
      if (deltaNanos <= 0n) break;

      const refundId = `refund:${charge.id}:${charge.amount_refunded}`;
      await db
        .insert(creditEntry)
        .values({
          id: refundId,
          accountId: entry.accountId,
          kind: "refund",
          state: "settled",
          amountNanos: -deltaNanos,
          details: {
            topUpId,
            chargeId: charge.id,
            amountRefundedCents: charge.amount_refunded,
          },
        })
        .onConflictDoNothing();
      break;
    }
  }
}
