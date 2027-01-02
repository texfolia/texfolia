import { and, eq } from "drizzle-orm";
import Stripe from "stripe";

import {
  type BillingInterval,
  formatPrice,
  type PaidPlanId,
  plans,
} from "#lib/billing/pricing.ts";
import { RequestError } from "#lib/request-error.ts";
import {
  ENDED_STATUSES,
  getPrepaidBalanceNanos,
  hasInFlightAutoRefill,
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
  organization,
  stripeWebhookEvent,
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

const priceSettings = {
  pro: {
    month: "STRIPE_PRO_PRICE_ID",
    year: "STRIPE_PRO_ANNUAL_PRICE_ID",
  },
  team: {
    month: "STRIPE_TEAM_PRICE_ID",
    year: "STRIPE_TEAM_ANNUAL_PRICE_ID",
  },
} as const;
type PriceSetting =
  (typeof priceSettings)[PaidPlanId][keyof (typeof priceSettings)[PaidPlanId]];

/**
 * The ID of a plan's price in Stripe. Stripe charges what its own price says,
 * so this refuses one that is not what `pricing.ts` says.
 */
export async function requirePlanPrice(
  stripe: Pick<Stripe, "prices">,
  settings: Partial<Record<PriceSetting, string>>,
  planId: PaidPlanId,
  interval: BillingInterval,
) {
  const setting = priceSettings[planId][interval];
  const priceId = settings[setting];
  if (!priceId) throw new RequestError(500, `${setting} is not set.`);
  const price = await stripe.prices.retrieve(priceId);
  const { name, usd } = plans[planId];
  if (
    !price.active ||
    price.currency !== "usd" ||
    price.unit_amount !== usd[interval] * 100 ||
    price.recurring?.interval !== interval ||
    price.recurring.interval_count !== 1
  )
    throw new RequestError(
      500,
      `${setting} is not a price of ${formatPrice(usd[interval])} a ${interval}, which ${name} costs.`,
    );
  return priceId;
}

/**
 * Keeps an organization from buying two plans. It refuses while there is one,
 * and closes checkouts left open elsewhere, such as for the other interval.
 */
export async function assertNoPlan(
  db: Db,
  stripe: Stripe,
  organizationId: string,
) {
  const [org] = await db
    .select({ customer: organization.stripeCustomerId })
    .from(organization)
    .where(eq(organization.id, organizationId));
  const customer = org?.customer;
  if (!customer) return;
  const subscriptions = await stripe.subscriptions.list({ customer });
  if (subscriptions.data.some(({ status }) => !ENDED_STATUSES.includes(status)))
    throw new RequestError(
      409,
      "This workspace already has a plan. Reload the page to see it.",
    );
  const sessions = await stripe.checkout.sessions.list({
    customer,
    status: "open",
    limit: 100,
  });
  for (const { id, mode } of sessions.data)
    if (mode === "subscription") await stripe.checkout.sessions.expire(id);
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
