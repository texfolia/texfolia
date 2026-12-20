import { stripe as betterAuthStripe } from "@better-auth/stripe";
import { APIError } from "better-auth/api";
import { and, count, desc, eq, inArray } from "drizzle-orm";
import Stripe from "stripe";

import type { Db } from "#lib/server/db/index.ts";
import {
  creditEntry,
  member,
  organization,
  subscription,
  user,
  userSettings,
} from "#lib/server/db/schema.ts";

export const NANOS_PER_CENT = 10_000_000n;
export const TOP_UP_METADATA_KEY = "texfolia_prepaid_top_up";
export const ENTITLED_STATUSES = ["active", "trialing"] as const;

export interface AutoRefillConfig {
  enabled: boolean;
  thresholdCents: number;
  amountCents: number;
  paymentMethod?: string | null;
  lastError?: string | null;
}

export interface TopUpDetails {
  amountCents: number;
  auto: boolean;
  savePaymentMethod: boolean;
  stripeCustomerId: string;
  paymentMethod?: string;
  sessionId?: string;
  paymentIntentId?: string;
}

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
    (plan === "team" && customerType !== "organization") ||
    (plan === "pro" && customerType === "organization") ||
    annual ||
    (plan === "pro" && seats !== undefined && seats !== 1)
  ) {
    throw new APIError("BAD_REQUEST", {
      message:
        "Choose Pro for a personal account or Team for an organization. Plans are billed monthly; Team seats follow organization membership.",
    });
  }
}

export function createBillingPlugin(opts: {
  stripeKey: string;
  webhookSecret: string;
  proPriceId: string;
  teamPriceId: string;
  onEvent?: (event: Stripe.Event) => Promise<void>;
}) {
  const stripeClient = new Stripe(opts.stripeKey || "sk_test_placeholder");
  return betterAuthStripe({
    stripeClient,
    stripeWebhookSecret: opts.webhookSecret || "whsec_placeholder",
    createCustomerOnSignUp: false,
    organization: { enabled: true },
    async onEvent(event) {
      await opts.onEvent?.(event);
    },
    subscription: {
      enabled: true,
      authorizeReference: async ({ user: u, referenceId }, ctx) => {
        const customerType =
          (ctx.body as { customerType?: string } | undefined)?.customerType ??
          (ctx.query as { customerType?: string } | undefined)?.customerType;
        if (customerType !== "organization") return referenceId === u.id;
        const membership = await ctx.context.adapter.findOne<{ role: string }>({
          model: "member",
          where: [
            { field: "organizationId", value: referenceId },
            { field: "userId", value: u.id },
          ],
        });
        return membership
          ? membership.role === "owner" || membership.role === "admin"
          : false;
      },
      plans: [
        { name: "pro", priceId: opts.proPriceId },
        {
          name: "team",
          priceId: opts.teamPriceId,
          seatPriceId: opts.teamPriceId,
        },
      ],
      getCheckoutSessionParams: ({ subscription: sub }) => ({
        params: {
          automatic_tax: { enabled: true },
          billing_address_collection: "required",
          tax_id_collection: { enabled: true },
          ...(sub.stripeCustomerId
            ? { customer_update: { name: "auto", address: "auto" } }
            : {}),
        },
      }),
    },
  });
}

function stripeId(
  value: string | { id: string } | null | undefined,
): string | null {
  if (!value) return null;
  return typeof value === "string" ? value : value.id;
}

export async function getPrepaidBalanceNanos(
  db: Db,
  accountId: string,
): Promise<bigint> {
  const rows = await db
    .select({ amountNanos: creditEntry.amountNanos, state: creditEntry.state })
    .from(creditEntry)
    .where(eq(creditEntry.accountId, accountId));
  let total = 0n;
  for (const r of rows) {
    if (r.state === "settled") total += r.amountNanos;
  }
  return total;
}

export async function readAutoRefillConfig(
  db: Db,
  accountId: string,
  isOrg: boolean,
): Promise<AutoRefillConfig> {
  const defaults: AutoRefillConfig = {
    enabled: false,
    thresholdCents: 500,
    amountCents: 2000,
    paymentMethod: null,
    lastError: null,
  };
  if (isOrg) {
    const [org] = await db
      .select({ metadata: organization.metadata })
      .from(organization)
      .where(eq(organization.id, accountId))
      .limit(1);
    if (!org?.metadata) return defaults;
    try {
      const parsed = JSON.parse(org.metadata) as {
        autoRefill?: Partial<AutoRefillConfig>;
      };
      return { ...defaults, ...parsed.autoRefill };
    } catch {
      return defaults;
    }
  }
  const [row] = await db
    .select({ settings: userSettings.settings })
    .from(userSettings)
    .where(eq(userSettings.userId, accountId))
    .limit(1);
  const saved = (
    row?.settings as { autoRefill?: Partial<AutoRefillConfig> } | undefined
  )?.autoRefill;
  return { ...defaults, ...saved };
}

export async function saveAutoRefillConfig(
  db: Db,
  accountId: string,
  isOrg: boolean,
  patch: Partial<AutoRefillConfig>,
): Promise<AutoRefillConfig> {
  const current = await readAutoRefillConfig(db, accountId, isOrg);
  const next: AutoRefillConfig = { ...current, ...patch };
  if (isOrg) {
    const [org] = await db
      .select({ metadata: organization.metadata })
      .from(organization)
      .where(eq(organization.id, accountId))
      .limit(1);
    let meta: Record<string, unknown> = {};
    try {
      meta = org?.metadata
        ? (JSON.parse(org.metadata) as Record<string, unknown>)
        : {};
    } catch {
      meta = {};
    }
    meta.autoRefill = next;
    await db
      .update(organization)
      .set({ metadata: JSON.stringify(meta) })
      .where(eq(organization.id, accountId));
  } else {
    const [row] = await db
      .select({ settings: userSettings.settings })
      .from(userSettings)
      .where(eq(userSettings.userId, accountId))
      .limit(1);
    const existing =
      (row?.settings as Record<string, unknown> | undefined) ?? {};
    const merged = { ...existing, autoRefill: next };
    await db
      .insert(userSettings)
      .values({ userId: accountId, settings: merged })
      .onConflictDoUpdate({
        target: userSettings.userId,
        set: { settings: merged, updatedAt: new Date() },
      });
  }
  return next;
}

export async function reservePrepaidTopUp(
  db: Db,
  opts: {
    id?: string;
    accountId: string;
    amountCents: number;
    auto: boolean;
    savePaymentMethod: boolean;
    stripeCustomerId: string;
    paymentMethod?: string;
  },
) {
  const id = opts.id ?? crypto.randomUUID();
  const details: TopUpDetails = {
    amountCents: opts.amountCents,
    auto: opts.auto,
    savePaymentMethod: opts.savePaymentMethod,
    stripeCustomerId: opts.stripeCustomerId,
    ...(opts.paymentMethod ? { paymentMethod: opts.paymentMethod } : {}),
  };
  const [entry] = await db
    .insert(creditEntry)
    .values({
      id,
      accountId: opts.accountId,
      kind: "top_up",
      state: "pending",
      amountNanos: 0n,
      details: details as unknown as Record<string, unknown>,
    })
    .returning();
  return { entry, details };
}

export async function startPrepaidTopUpCheckout(
  db: Db,
  stripe: Stripe,
  opts: {
    accountId: string;
    isOrg: boolean;
    email: string;
    name: string;
    amountCents: number;
    savePaymentMethod: boolean;
    origin: string;
  },
) {
  let stripeCustomerId: string | null = null;
  if (opts.isOrg) {
    const [org] = await db
      .select({ stripeCustomerId: organization.stripeCustomerId })
      .from(organization)
      .where(eq(organization.id, opts.accountId))
      .limit(1);
    stripeCustomerId = org?.stripeCustomerId ?? null;
  } else {
    const [u] = await db
      .select({ stripeCustomerId: user.stripeCustomerId })
      .from(user)
      .where(eq(user.id, opts.accountId))
      .limit(1);
    stripeCustomerId = u?.stripeCustomerId ?? null;
  }

  if (!stripeCustomerId) {
    const customer = await stripe.customers.create({
      name: opts.name,
      email: opts.email,
      metadata: opts.isOrg
        ? { organizationId: opts.accountId, customerType: "organization" }
        : { userId: opts.accountId, customerType: "user" },
    });
    stripeCustomerId = customer.id;
    if (opts.isOrg) {
      await db
        .update(organization)
        .set({ stripeCustomerId })
        .where(eq(organization.id, opts.accountId));
    } else {
      await db
        .update(user)
        .set({ stripeCustomerId })
        .where(eq(user.id, opts.accountId));
    }
  }

  const { entry } = await reservePrepaidTopUp(db, {
    accountId: opts.accountId,
    amountCents: opts.amountCents,
    auto: false,
    savePaymentMethod: opts.savePaymentMethod,
    stripeCustomerId,
  });

  const returnUrl = new URL("/settings/billing", opts.origin);
  if (opts.isOrg) returnUrl.searchParams.set("organizationId", opts.accountId);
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
  if (!item)
    throw new Error(
      "Team subscription has no item matching STRIPE_TEAM_PRICE_ID",
    );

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
  opts: { accountId: string; isOrg: boolean; stripeCustomerId: string },
): Promise<{ triggered: boolean; topUpId?: string; status?: string }> {
  const config = await readAutoRefillConfig(db, opts.accountId, opts.isOrg);
  if (!config.enabled || !config.paymentMethod) return { triggered: false };

  const balanceNanos = await getPrepaidBalanceNanos(db, opts.accountId);
  if (balanceNanos >= BigInt(config.thresholdCents) * NANOS_PER_CENT) {
    return { triggered: false };
  }

  const { entry } = await reservePrepaidTopUp(db, {
    accountId: opts.accountId,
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
    await settlePaymentIntentTopUp(db, intent, opts.isOrg);
  }
  return { triggered: true, topUpId: entry.id, status: intent.status };
}

export async function recordUsageAndMaybeAutoRefill(
  db: Db,
  opts: {
    accountId: string;
    isOrg: boolean;
    meter: "compile" | "ai" | "storage";
    costNanos: bigint;
    units?: bigint;
    userId?: string;
    projectId?: string;
    stripeClient?: Pick<Stripe, "paymentIntents">;
    stripeKey?: string;
  },
): Promise<{ usageEntryId: string; autoRefillTriggered: boolean }> {
  const usageEntryId = `usage:${opts.meter}:${crypto.randomUUID()}`;
  const now = new Date();
  const periodStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
  );
  const absCost = opts.costNanos >= 0n ? opts.costNanos : -opts.costNanos;
  await db.insert(creditEntry).values({
    id: usageEntryId,
    accountId: opts.accountId,
    kind: "usage",
    state: "settled",
    amountNanos: -absCost,
    meter: opts.meter,
    units: opts.units ?? 1n,
    includedUnits: 0n,
    quotedNanos: absCost,
    periodStart,
    userId: opts.userId ?? null,
    projectId: opts.projectId ?? null,
  });

  const stripe =
    opts.stripeClient ??
    (opts.stripeKey ? new Stripe(opts.stripeKey) : undefined);
  if (!stripe) return { usageEntryId, autoRefillTriggered: false };

  let stripeCustomerId: string | null = null;
  if (opts.isOrg) {
    const [org] = await db
      .select({ stripeCustomerId: organization.stripeCustomerId })
      .from(organization)
      .where(eq(organization.id, opts.accountId))
      .limit(1);
    stripeCustomerId = org?.stripeCustomerId ?? null;
  } else {
    const [u] = await db
      .select({ stripeCustomerId: user.stripeCustomerId })
      .from(user)
      .where(eq(user.id, opts.accountId))
      .limit(1);
    stripeCustomerId = u?.stripeCustomerId ?? null;
  }

  if (!stripeCustomerId) return { usageEntryId, autoRefillTriggered: false };

  const refill = await runAutoRefillIfDue(db, stripe, {
    accountId: opts.accountId,
    isOrg: opts.isOrg,
    stripeCustomerId,
  });
  return { usageEntryId, autoRefillTriggered: refill.triggered };
}

async function settlePaymentIntentTopUp(
  db: Db,
  intent: Stripe.PaymentIntent,
  isOrgHint?: boolean,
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
  await db
    .update(creditEntry)
    .set({
      state: "settled",
      amountNanos,
      details: { ...details, paymentIntentId: intent.id },
    })
    .where(eq(creditEntry.id, topUpId));

  if (intent.setup_future_usage === "off_session") {
    const pm = stripeId(intent.payment_method);
    if (pm) {
      const isOrg =
        isOrgHint ??
        Boolean(
          (
            await db
              .select({ id: organization.id })
              .from(organization)
              .where(eq(organization.id, entry.accountId))
              .limit(1)
          )[0],
        );
      await saveAutoRefillConfig(db, entry.accountId, isOrg, {
        paymentMethod: pm,
        lastError: null,
      });
    }
  }
}

export async function handleStripeEvent(db: Db, event: Stripe.Event) {
  switch (event.type) {
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const sub = event.data.object as Stripe.Subscription;
      const referenceId =
        sub.metadata?.referenceId ||
        sub.metadata?.organizationId ||
        sub.metadata?.userId;
      const plan =
        sub.metadata?.plan ||
        (sub.metadata?.customerType === "organization" ? "team" : "pro");
      const customerId = stripeId(sub.customer);
      const seats = sub.items?.data?.[0]?.quantity ?? 1;

      const [existing] = await db
        .select()
        .from(subscription)
        .where(eq(subscription.stripeSubscriptionId, sub.id))
        .limit(1);

      const status =
        event.type === "customer.subscription.deleted"
          ? "canceled"
          : sub.status;
      if (existing) {
        await db
          .update(subscription)
          .set({
            status,
            seats,
            cancelAtPeriodEnd: Boolean(sub.cancel_at_period_end),
          })
          .where(eq(subscription.id, existing.id));
      } else if (referenceId) {
        await db.insert(subscription).values({
          id: crypto.randomUUID(),
          plan,
          referenceId,
          stripeCustomerId: customerId,
          stripeSubscriptionId: sub.id,
          status,
          seats,
          cancelAtPeriodEnd: Boolean(sub.cancel_at_period_end),
        });
      }
      break;
    }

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
        const isOrg = Boolean(
          (
            await db
              .select({ id: organization.id })
              .from(organization)
              .where(eq(organization.id, entry.accountId))
              .limit(1)
          )[0],
        );
        await saveAutoRefillConfig(db, entry.accountId, isOrg, {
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
      const refundId = `refund:${charge.id}:${charge.amount_refunded}`;
      await db
        .insert(creditEntry)
        .values({
          id: refundId,
          accountId: entry.accountId,
          kind: "refund",
          state: "settled",
          amountNanos: -BigInt(charge.amount_refunded) * NANOS_PER_CENT,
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
