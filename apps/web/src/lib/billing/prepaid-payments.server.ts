import type { Db } from "@texfolia/db";
import {
  organization,
  prepaidAccount,
  prepaidTopUp,
  user,
} from "@texfolia/db/schema";
import { and, eq, isNull, sql } from "drizzle-orm";
import type Stripe from "stripe";
import * as v from "valibot";

import { isOrgAdmin } from "#/lib/organizations/roles";

import {
  billingCurrency,
  nanosPerCent,
  prepaidPricing,
} from "./prepaid-pricing";
import { type BillingScope, lockPrepaidAccount } from "./prepaid.server";
import { getStripeClient } from "./stripe";
import { BillingError } from "./usage";

type TopUp = typeof prepaidTopUp.$inferSelect;
const metadataKey = "texfolia_prepaid_top_up";
const stripeRetryMs = 23 * 60 * 60_000;

export async function requirePrepaidManager(
  db: Db,
  userId: string,
  organizationId?: string,
): Promise<BillingScope> {
  if (!prepaidPricing())
    throw new BillingError("Prepaid billing is unavailable.", 503);
  if (organizationId) {
    const member = await db.query.member.findFirst({
      where: { userId, organizationId },
      columns: { role: true },
    });
    if (!member || !isOrgAdmin(member.role))
      throw new BillingError(
        "Only an organization owner or admin can manage prepaid credit.",
        403,
      );
  }
  return {
    referenceId: organizationId ?? userId,
    organization: !!organizationId,
  };
}

function stripeId(value: string | { id: string } | null) {
  return typeof value === "string" ? value : (value?.id ?? null);
}

async function billingCustomer(db: Db, scope: BillingScope, stripe: Stripe) {
  const table = scope.organization ? organization : user;
  const [account] = await db
    .select({
      name: table.name,
      customer: table.stripeCustomerId,
    })
    .from(table)
    .where(eq(table.id, scope.referenceId));
  if (!account) throw new BillingError("Billing account not found.", 404);
  if (account.customer) return account.customer;
  const person = scope.organization
    ? null
    : await db.query.user.findFirst({
        where: { id: scope.referenceId },
        columns: { email: true, emailVerified: true },
      });
  if (person && !person.emailVerified)
    throw new BillingError(
      "Verify your email before adding prepaid credit.",
      403,
    );

  const prior = await db.query.subscription.findFirst({
    where: {
      referenceId: scope.referenceId,
      stripeCustomerId: { isNotNull: true },
    },
    columns: { stripeCustomerId: true },
    orderBy: { periodEnd: "desc" },
  });
  if (prior?.stripeCustomerId) return prior.stripeCustomerId;

  // Match Better Auth's customer metadata so subscription checkout can reuse
  // this customer even if the database write needs to be retried.
  const customer = await stripe.customers.create(
    {
      name: account.name,
      email: person?.email,
      metadata: scope.organization
        ? { organizationId: scope.referenceId, customerType: "organization" }
        : { userId: scope.referenceId, customerType: "user" },
    },
    { idempotencyKey: `texfolia-billing-customer:${scope.referenceId}` },
  );
  const [updated] = await db
    .update(table)
    .set({ stripeCustomerId: customer.id })
    .where(and(eq(table.id, scope.referenceId), isNull(table.stripeCustomerId)))
    .returning({ customer: table.stripeCustomerId });
  if (updated?.customer) return updated.customer;
  const [existing] = await db
    .select({ customer: table.stripeCustomerId })
    .from(table)
    .where(eq(table.id, scope.referenceId));
  if (!existing?.customer)
    throw new BillingError("Billing account not found.", 404);
  return existing.customer;
}

export async function startTopUp(
  db: Db,
  scope: BillingScope,
  request: { id: string; amountCents: number; savePaymentMethod: boolean },
  client?: Stripe,
) {
  const stripe =
    client ?? (await getStripeClient(process.env.STRIPE_SECRET_KEY ?? ""));
  const stripeCustomerId = await billingCustomer(db, scope, stripe);
  const attempt = await db.transaction(async (tx) => {
    await lockPrepaidAccount(tx, scope);
    await tx
      .insert(prepaidTopUp)
      .values({
        ...request,
        stripeCustomerId,
        kind: "manual",
        referenceId: scope.referenceId,
      })
      .onConflictDoNothing();
    const [row] = await tx
      .select()
      .from(prepaidTopUp)
      .where(eq(prepaidTopUp.id, request.id));
    if (
      !row ||
      row.kind !== "manual" ||
      row.referenceId !== scope.referenceId ||
      row.amountCents !== request.amountCents ||
      row.savePaymentMethod !== request.savePaymentMethod
    )
      throw new BillingError("This top-up reference is already in use.", 409);
    return row;
  });
  if (attempt.state !== "pending") return { url: null };
  const baseUrl = process.env.BETTER_AUTH_URL;
  if (!baseUrl) throw new Error("Billing return URL is unavailable");
  const returnUrl = new URL("/settings/billing", baseUrl);
  if (scope.organization)
    returnUrl.searchParams.set("organizationId", scope.referenceId);
  const successUrl = new URL(returnUrl);
  successUrl.searchParams.set("topUp", attempt.id);

  let session;
  if (attempt.stripeSessionId)
    session = await stripe.checkout.sessions.retrieve(attempt.stripeSessionId);
  else {
    if (Date.now() - attempt.createdAt.getTime() >= stripeRetryMs)
      return { url: null };
    session = await stripe.checkout.sessions.create(
      {
        customer: attempt.stripeCustomerId,
        mode: "payment",
        allowed_payment_method_types: ["card"],
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: billingCurrency,
              unit_amount: attempt.amountCents,
              product_data: { name: "Texfolia prepaid credit" },
            },
          },
        ],
        success_url: successUrl.href,
        cancel_url: returnUrl.href,
        metadata: { [metadataKey]: attempt.id },
        payment_intent_data: {
          metadata: { [metadataKey]: attempt.id },
          ...(attempt.savePaymentMethod && {
            setup_future_usage: "off_session",
          }),
        },
      },
      { idempotencyKey: `texfolia-top-up:${attempt.id}` },
    );
    await db
      .update(prepaidTopUp)
      .set({ stripeSessionId: session.id })
      .where(eq(prepaidTopUp.id, attempt.id));
  }
  return { url: session.status === "open" ? session.url : null };
}

export async function saveAutoRefill(
  db: Db,
  scope: BillingScope,
  settings: { thresholdCents: number; amountCents: number } | null,
) {
  await db.transaction(async (tx) => {
    const account = await lockPrepaidAccount(tx, scope);
    const needsReview =
      settings &&
      (await tx.query.prepaidTopUp.findFirst({
        where: {
          referenceId: scope.referenceId,
          kind: "auto",
          state: "review",
        },
        columns: { id: true },
      }));
    if (needsReview)
      throw new BillingError(
        "A previous auto-refill needs billing review. You can still add credit manually.",
        409,
      );
    if (settings && !account.refillPaymentMethod)
      throw new BillingError(
        "Save a card during a manual top-up before enabling auto-refill.",
        400,
      );
    await tx
      .update(prepaidAccount)
      .set({
        refillThresholdCents: settings?.thresholdCents ?? null,
        refillAmountCents: settings?.amountCents ?? null,
        refillError: null,
        refillArmed: true,
      })
      .where(eq(prepaidAccount.referenceId, scope.referenceId));
  });
}

async function creditTopUp(db: Db, intent: Stripe.PaymentIntent) {
  const id = intent.metadata[metadataKey];
  if (!v.is(v.pipe(v.string(), v.uuid()), id) || intent.status !== "succeeded")
    return;
  const [attempt] = await db
    .select()
    .from(prepaidTopUp)
    .where(eq(prepaidTopUp.id, id));
  if (!attempt) return;
  if (
    attempt.amountCents !== intent.amount_received ||
    intent.currency !== billingCurrency ||
    stripeId(intent.customer) !== attempt.stripeCustomerId
  )
    throw new Error("Prepaid payment does not match the top-up");
  await db.transaction(async (tx) => {
    await tx
      .select({ id: prepaidAccount.referenceId })
      .from(prepaidAccount)
      .where(eq(prepaidAccount.referenceId, attempt.referenceId))
      .for("update");
    const [credited] = await tx
      .update(prepaidTopUp)
      .set({
        state: "paid",
        paidAt: new Date(),
        stripePaymentIntentId: intent.id,
      })
      .where(and(eq(prepaidTopUp.id, id), isNull(prepaidTopUp.paidAt)))
      .returning({ refundedCents: prepaidTopUp.refundedCents });
    if (!credited) return;
    const method = stripeId(intent.payment_method);
    const funding =
      BigInt(attempt.amountCents - credited.refundedCents) * nanosPerCent;
    await tx
      .update(prepaidAccount)
      .set({
        balanceNanos: sql`${prepaidAccount.balanceNanos} + ${funding}`,
        refillArmed: sql`case
        when ${prepaidAccount.refillThresholdCents} is null then true
        when ${prepaidAccount.balanceNanos} + ${funding} >
          ${prepaidAccount.refillThresholdCents}::bigint * ${nanosPerCent} then true
        when ${attempt.kind} = 'auto' then false
        else ${prepaidAccount.refillArmed}
      end`,
        ...(attempt.savePaymentMethod &&
          intent.setup_future_usage === "off_session" &&
          method && {
            stripeCustomerId: attempt.stripeCustomerId,
            refillPaymentMethod: method,
          }),
      })
      .where(eq(prepaidAccount.referenceId, attempt.referenceId));
  });
}

async function stopAutoRefill(
  db: Db,
  attempt: TopUp,
  state: "failed" | "review",
  message: string,
) {
  await db.transaction(async (tx) => {
    await tx
      .select({ id: prepaidAccount.referenceId })
      .from(prepaidAccount)
      .where(eq(prepaidAccount.referenceId, attempt.referenceId))
      .for("update");
    const [stopped] = await tx
      .update(prepaidTopUp)
      .set({ state })
      .where(
        and(eq(prepaidTopUp.id, attempt.id), eq(prepaidTopUp.state, "pending")),
      )
      .returning({ id: prepaidTopUp.id });
    if (stopped)
      await tx
        .update(prepaidAccount)
        .set({
          refillThresholdCents: null,
          refillAmountCents: null,
          refillError: message,
        })
        .where(eq(prepaidAccount.referenceId, attempt.referenceId));
  });
}

async function reverseRefund(db: Db, charge: Stripe.Charge) {
  const id = charge.metadata[metadataKey];
  const paymentIntentId = stripeId(charge.payment_intent);
  if (!paymentIntentId || !v.is(v.pipe(v.string(), v.uuid()), id)) return;
  const [attempt] = await db
    .select()
    .from(prepaidTopUp)
    .where(eq(prepaidTopUp.id, id));
  if (
    !attempt ||
    attempt.amountCents !== charge.amount ||
    charge.currency !== billingCurrency ||
    stripeId(charge.customer) !== attempt.stripeCustomerId
  )
    return;
  await db.transaction(async (tx) => {
    await tx
      .select({ id: prepaidAccount.referenceId })
      .from(prepaidAccount)
      .where(eq(prepaidAccount.referenceId, attempt.referenceId))
      .for("update");
    const [current] = await tx
      .select()
      .from(prepaidTopUp)
      .where(eq(prepaidTopUp.id, id));
    if (
      !current ||
      (current.stripePaymentIntentId &&
        current.stripePaymentIntentId !== paymentIntentId)
    )
      return;
    const total = Math.min(charge.amount_refunded, current.amountCents);
    if (total <= current.refundedCents) return;
    await tx
      .update(prepaidTopUp)
      .set({ refundedCents: total, stripePaymentIntentId: paymentIntentId })
      .where(eq(prepaidTopUp.id, id));
    if (!current.paidAt) return;
    const nanos = BigInt(total - current.refundedCents) * nanosPerCent;
    await tx
      .update(prepaidAccount)
      .set({
        balanceNanos: sql`${prepaidAccount.balanceNanos} - ${nanos}`,
        refillArmed: false,
      })
      .where(eq(prepaidAccount.referenceId, current.referenceId));
  });
}

export async function prepaidStripeEvent(db: Db, event: Stripe.Event) {
  if (event.type === "payment_intent.succeeded") {
    await creditTopUp(db, event.data.object);
  } else if (event.type === "charge.refunded") {
    await reverseRefund(db, event.data.object);
  } else if (event.type === "payment_intent.payment_failed") {
    const intent = event.data.object;
    const id = intent.metadata[metadataKey];
    if (!v.is(v.pipe(v.string(), v.uuid()), id)) return;
    const [attempt] = await db
      .select()
      .from(prepaidTopUp)
      .where(and(eq(prepaidTopUp.id, id), eq(prepaidTopUp.kind, "auto")));
    if (attempt)
      await stopAutoRefill(
        db,
        attempt,
        "failed",
        "Auto-refill payment failed. Update your card or add credit manually.",
      );
  }
}

async function claimAutoRefill(db: Db, scope: BillingScope) {
  return db.transaction(async (tx) => {
    const account = await lockPrepaidAccount(tx, scope);
    if (
      !account.stripeCustomerId ||
      !account.refillPaymentMethod ||
      account.refillThresholdCents === null ||
      account.refillAmountCents === null
    )
      return null;
    const [pending] = await tx
      .select()
      .from(prepaidTopUp)
      .where(
        and(
          eq(prepaidTopUp.referenceId, scope.referenceId),
          eq(prepaidTopUp.kind, "auto"),
          sql`${prepaidTopUp.state} in ('pending', 'review')`,
        ),
      );
    const owner = scope.organization
      ? await tx.query.organization.findFirst({
          where: { id: scope.referenceId },
          columns: { id: true },
        })
      : await tx.query.user.findFirst({
          where: { id: scope.referenceId },
          columns: { id: true },
        });
    if (!owner) {
      await tx
        .update(prepaidAccount)
        .set({ refillThresholdCents: null, refillAmountCents: null })
        .where(eq(prepaidAccount.referenceId, scope.referenceId));
      return null;
    }
    if (pending) return pending.state === "pending" ? pending : null;
    if (
      !account.refillArmed ||
      account.balanceNanos > BigInt(account.refillThresholdCents) * nanosPerCent
    )
      return null;
    const [attempt] = await tx
      .insert(prepaidTopUp)
      .values({
        id: crypto.randomUUID(),
        referenceId: scope.referenceId,
        kind: "auto",
        amountCents: account.refillAmountCents,
        stripeCustomerId: account.stripeCustomerId,
        paymentMethod: account.refillPaymentMethod,
      })
      .returning();
    return attempt ?? null;
  });
}

export async function reconcileAutoRefills(db: Db, stripe: Stripe) {
  const { rows } = await db.execute<BillingScope>(sql`
    select reference_id as "referenceId", organization from ${prepaidAccount} account
    where refill_threshold_cents is not null and (
      (refill_armed and balance_nanos <= refill_threshold_cents::bigint * ${nanosPerCent})
      or exists (
        select 1 from ${prepaidTopUp} payment
        where payment.reference_id = account.reference_id and payment.kind = 'auto' and payment.state = 'pending'
      )
    )
    order by reference_id limit 25
  `);
  for (const scope of rows) {
    const attempt = await claimAutoRefill(db, scope);
    if (!attempt?.paymentMethod) continue;
    if (
      Date.now() - attempt.createdAt.getTime() >= stripeRetryMs &&
      !attempt.stripePaymentIntentId
    ) {
      await stopAutoRefill(
        db,
        attempt,
        "review",
        "An auto-refill needs billing review. You can still add credit manually.",
      );
      continue;
    }
    try {
      const intent = attempt.stripePaymentIntentId
        ? await stripe.paymentIntents.retrieve(attempt.stripePaymentIntentId)
        : await stripe.paymentIntents.create(
            {
              amount: attempt.amountCents,
              currency: billingCurrency,
              customer: attempt.stripeCustomerId,
              payment_method: attempt.paymentMethod,
              allowed_payment_method_types: ["card"],
              off_session: true,
              confirm: true,
              metadata: { [metadataKey]: attempt.id },
            },
            { idempotencyKey: `texfolia-auto-refill:${attempt.id}` },
          );
      await db
        .update(prepaidTopUp)
        .set({ stripePaymentIntentId: intent.id })
        .where(eq(prepaidTopUp.id, attempt.id));
      if (intent.status === "succeeded") await creditTopUp(db, intent);
      else if (intent.status !== "processing")
        await stopAutoRefill(
          db,
          attempt,
          "failed",
          "Auto-refill needs a new payment method or authorization. Add credit manually.",
        );
    } catch (error) {
      if (error instanceof Error && error.name === "StripeCardError")
        await stopAutoRefill(
          db,
          attempt,
          "failed",
          "Auto-refill payment failed. Update your card or add credit manually.",
        );
      else
        console.error("Auto-refill will retry", { topUpId: attempt.id, error });
    }
  }
}
