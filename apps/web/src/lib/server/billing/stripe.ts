import { APIError } from "better-auth/api";
import { and, count, desc, eq, inArray } from "drizzle-orm";
import Stripe from "stripe";

import { formatPrice, type PaidPlanId, plans } from "#lib/billing/pricing.ts";
import {
  ENTITLED_STATUSES,
  getPrepaidBalanceNanos,
  hasInFlightAutoRefill,
  isEntitled,
  lockOrganizationWallet,
  NANOS_PER_CENT,
  readAutoRefillConfig,
  reservePrepaidTopUp,
  saveAutoRefillConfig,
  TOP_UP_METADATA_KEY,
  type TopUpDetails,
} from "#lib/server/billing/ledger.ts";
import type { Db, Transaction } from "#lib/server/db/index.ts";
import {
  creditEntry,
  member,
  organization,
  stripeWebhookEvent,
  subscription,
} from "#lib/server/db/schema.ts";

export function createStripeClient(secret?: string, webhookSecret?: string) {
  return secret && webhookSecret ? new Stripe(secret) : undefined;
}

function stripeId(
  value: string | { id: string } | null | undefined,
): string | null {
  if (!value) return null;
  return typeof value === "string" ? value : value.id;
}

/**
 * Enforces Texfolia plan rules on Better Auth's `/subscription/upgrade` route.
 * Every workspace (personal 1-member or team) is an organization. Returns the
 * plan that is being bought.
 */
export function assertBillingScope(ctx: {
  path?: string;
  body?: {
    plan?: unknown;
    customerType?: unknown;
    annual?: unknown;
    seats?: unknown;
  };
}): PaidPlanId | undefined {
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
  return plan;
}

/**
 * Refuses to sell a plan for anything but its price in `pricing.ts`.
 * Stripe charges what its own price says, which is set in Stripe.
 */
export async function assertPlanPrice(
  stripe: {
    prices: {
      retrieve(
        id: string,
      ): Promise<
        Pick<Stripe.Price, "active" | "currency" | "recurring" | "unit_amount">
      >;
    };
  },
  planId: PaidPlanId,
  priceId?: string,
) {
  const setting = `STRIPE_${planId.toUpperCase()}_PRICE_ID`;
  if (!priceId)
    throw new APIError("INTERNAL_SERVER_ERROR", {
      message: `${setting} is not set.`,
    });
  const price = await stripe.prices.retrieve(priceId);
  const { name, monthlyUsd } = plans[planId];
  if (
    !price.active ||
    price.currency !== "usd" ||
    price.unit_amount !== monthlyUsd * 100 ||
    price.recurring?.interval !== "month" ||
    price.recurring.interval_count !== 1
  )
    throw new APIError("INTERNAL_SERVER_ERROR", {
      message: `${setting} is not a price of ${formatPrice(monthlyUsd)} a month, which ${name} costs.`,
    });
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

type SeatSubscription = Pick<Stripe.Subscription, "id" | "status"> & {
  items: {
    data: (Pick<Stripe.SubscriptionItem, "id" | "quantity"> & {
      price: Pick<Stripe.Price, "id">;
    })[];
  };
};

type SeatClient = {
  subscriptions: {
    retrieve(id: string): Promise<SeatSubscription>;
    update(
      id: string,
      params: Stripe.SubscriptionUpdateParams,
    ): Promise<unknown>;
  };
};

type PrepaidIntent = Pick<
  Stripe.PaymentIntent,
  | "id"
  | "status"
  | "amount_received"
  | "currency"
  | "customer"
  | "metadata"
  | "payment_method"
  | "setup_future_usage"
>;
export type RefillClient = {
  paymentIntents: {
    create(
      params: Stripe.PaymentIntentCreateParams,
      options: Stripe.RequestOptions,
    ): Promise<PrepaidIntent>;
  };
};

export async function syncOrganizationSeats(
  db: Db,
  stripe: SeatClient,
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
  if (!isEntitled(remote.status)) {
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
  stripe: RefillClient,
  opts: { organizationId: string; stripeCustomerId: string },
): Promise<{ triggered: boolean; topUpId?: string; status?: string }> {
  const reserved = await db.transaction(async (tx) => {
    await lockOrganizationWallet(tx, opts.organizationId);
    const config = await readAutoRefillConfig(tx, opts.organizationId);
    const paymentMethod = config.paymentMethod;
    if (!config.enabled || !paymentMethod) return null;
    const balance = await getPrepaidBalanceNanos(tx, opts.organizationId);
    if (balance >= BigInt(config.thresholdCents) * NANOS_PER_CENT) return null;
    if (await hasInFlightAutoRefill(tx, opts.organizationId)) return null;

    const { entry } = await reservePrepaidTopUp(tx, {
      organizationId: opts.organizationId,
      amountCents: config.amountCents,
      auto: true,
      savePaymentMethod: false,
      stripeCustomerId: opts.stripeCustomerId,
      paymentMethod,
    });
    return { entry, amountCents: config.amountCents, paymentMethod };
  });
  if (!reserved) return { triggered: false };
  const { entry, amountCents, paymentMethod } = reserved;

  const intent = await stripe.paymentIntents.create(
    {
      amount: amountCents,
      currency: "usd",
      customer: opts.stripeCustomerId,
      payment_method: paymentMethod,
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
  db: Db | Transaction,
  intent: PrepaidIntent,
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
type PrepaidEvent =
  | {
      id: string;
      type: "payment_intent.succeeded";
      data: { object: PrepaidIntent };
    }
  | {
      id: string;
      type: "payment_intent.payment_failed";
      data: { object: Pick<Stripe.PaymentIntent, "id" | "metadata"> };
    }
  | {
      id: string;
      type: "charge.refunded";
      data: {
        object: Pick<Stripe.Charge, "id" | "metadata" | "amount_refunded">;
      };
    };

export async function handleStripeCreditEvent(
  db: Db,
  event: Stripe.Event | PrepaidEvent,
) {
  if (
    event.type !== "payment_intent.succeeded" &&
    event.type !== "payment_intent.payment_failed" &&
    event.type !== "charge.refunded"
  )
    return;

  await db.transaction(async (tx) => {
    if (event.id) {
      const inserted = await tx
        .insert(stripeWebhookEvent)
        .values({ eventId: event.id, type: event.type })
        .onConflictDoNothing()
        .returning({ eventId: stripeWebhookEvent.eventId });
      if (inserted.length === 0) return;
    }

    switch (event.type) {
      case "payment_intent.succeeded": {
        await settlePaymentIntentTopUp(tx, event.data.object);
        break;
      }

      case "payment_intent.payment_failed": {
        const intent = event.data.object;
        const topUpId = intent.metadata?.[TOP_UP_METADATA_KEY];
        if (!topUpId) break;
        const [entry] = await tx
          .select()
          .from(creditEntry)
          .where(eq(creditEntry.id, topUpId))
          .limit(1);
        if (!entry) break;
        await tx
          .update(creditEntry)
          .set({ state: "failed" })
          .where(
            and(eq(creditEntry.id, topUpId), eq(creditEntry.state, "pending")),
          );
        const details = (entry.details ?? {}) as Partial<TopUpDetails>;
        if (details.auto) {
          await saveAutoRefillConfig(tx, entry.accountId, {
            enabled: false,
            lastError:
              "Auto-refill payment failed. Update your card or add credit manually.",
          });
        }
        break;
      }

      case "charge.refunded": {
        const charge = event.data.object;
        const topUpId = charge.metadata?.[TOP_UP_METADATA_KEY];
        if (!topUpId || !charge.amount_refunded) break;
        const [entry] = await tx
          .select()
          .from(creditEntry)
          .where(eq(creditEntry.id, topUpId))
          .limit(1);
        if (!entry) break;

        await lockOrganizationWallet(tx, entry.accountId);

        // Stripe reports cumulative `amount_refunded` on the Charge; only deduct
        // the incremental delta not yet recorded in the ledger.
        const existingRefunds = await tx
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
          if (r.details?.chargeId === charge.id) {
            alreadyRefundedNanos += -r.amountNanos;
          }
        }
        const targetRefundedNanos =
          BigInt(charge.amount_refunded) * NANOS_PER_CENT;
        const deltaNanos = targetRefundedNanos - alreadyRefundedNanos;
        if (deltaNanos <= 0n) break;

        const refundId = `refund:${charge.id}:${charge.amount_refunded}`;
        await tx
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
  });
}
