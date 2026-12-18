import type Stripe from "stripe";
import * as v from "valibot";

import {
  claimAutoRefill,
  dueAutoRefills,
  findTopUp,
  noteTopUp,
  readBillingCustomer,
  recordTopUpRefund,
  reserveTopUp,
  saveBillingCustomer,
  settleTopUp,
  stopAutoRefill,
  type TopUpRequest,
} from "~/data/billing/prepaid-payments.server";
import type { BillingScope } from "~/data/billing/prepaid.server";
import type { Db } from "~/db";
import { env as serverEnv } from "~/server-env";

import { billingCurrency } from "./prepaid-pricing";
import { getStripeClient } from "./stripe";

const metadataKey = "texfolia_prepaid_top_up";
const stripeRetryMs = 23 * 60 * 60_000;

function stripeId(value: string | { id: string } | null) {
  return typeof value === "string" ? value : (value?.id ?? null);
}

async function billingCustomer(db: Db, scope: BillingScope, stripe: Stripe) {
  const account = await readBillingCustomer(db, scope);
  if (typeof account === "string") return account;

  // Match Better Auth's customer metadata so subscription checkout can reuse
  // this customer even if the database write needs to be retried.
  const customer = await stripe.customers.create(
    {
      name: account.name,
      email: account.email,
      metadata: scope.organization
        ? { organizationId: scope.referenceId, customerType: "organization" }
        : { userId: scope.referenceId, customerType: "user" },
    },
    { idempotencyKey: `texfolia-billing-customer:${scope.referenceId}` },
  );
  return saveBillingCustomer(db, scope, customer.id);
}

export async function startTopUp(
  db: Db,
  scope: BillingScope,
  request: TopUpRequest,
  client?: Stripe,
) {
  const stripe =
    client ?? (await getStripeClient(serverEnv.STRIPE_SECRET_KEY ?? ""));
  const stripeCustomerId = await billingCustomer(db, scope, stripe);
  const attempt = await reserveTopUp(db, scope, request, stripeCustomerId);
  if (attempt.state !== "pending") return { url: null };
  const baseUrl = serverEnv.BETTER_AUTH_URL;
  if (!baseUrl) throw new Error("Billing return URL is unavailable");
  const returnUrl = new URL("/settings/billing", baseUrl);
  if (scope.organization)
    returnUrl.searchParams.set("organizationId", scope.referenceId);
  const successUrl = new URL(returnUrl);
  successUrl.searchParams.set("topUp", request.id);

  let session;
  if (attempt.details.sessionId)
    session = await stripe.checkout.sessions.retrieve(
      attempt.details.sessionId,
    );
  else {
    if (Date.now() - attempt.createdAt.getTime() >= stripeRetryMs)
      return { url: null };
    session = await stripe.checkout.sessions.create(
      {
        customer: attempt.details.stripeCustomerId,
        mode: "payment",
        allowed_payment_method_types: ["card"],
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: billingCurrency,
              unit_amount: attempt.details.amountCents,
              product_data: { name: "Texfolia prepaid credit" },
            },
          },
        ],
        success_url: successUrl.href,
        cancel_url: returnUrl.href,
        metadata: { [metadataKey]: request.id },
        payment_intent_data: {
          metadata: { [metadataKey]: request.id },
          ...(attempt.details.savePaymentMethod && {
            setup_future_usage: "off_session",
          }),
        },
      },
      { idempotencyKey: `texfolia-top-up:${request.id}` },
    );
    await noteTopUp(db, request.id, { sessionId: session.id });
  }
  return { url: session.status === "open" ? session.url : null };
}

async function creditTopUp(db: Db, intent: Stripe.PaymentIntent) {
  const id = intent.metadata[metadataKey];
  if (!v.is(v.pipe(v.string(), v.uuid()), id) || intent.status !== "succeeded")
    return;
  const attempt = await findTopUp(db, id);
  if (!attempt) return;
  if (
    attempt.details.amountCents !== intent.amount_received ||
    intent.currency !== billingCurrency ||
    stripeId(intent.customer) !== attempt.details.stripeCustomerId
  )
    throw new Error("Prepaid payment does not match the top-up");
  await settleTopUp(
    db,
    attempt,
    intent.id,
    intent.setup_future_usage === "off_session"
      ? stripeId(intent.payment_method)
      : null,
  );
}

async function reverseRefund(db: Db, charge: Stripe.Charge) {
  const id = charge.metadata[metadataKey];
  const paymentIntentId = stripeId(charge.payment_intent);
  if (!paymentIntentId || !v.is(v.pipe(v.string(), v.uuid()), id)) return;
  const attempt = await findTopUp(db, id);
  if (
    !attempt ||
    attempt.details.amountCents !== charge.amount ||
    charge.currency !== billingCurrency ||
    stripeId(charge.customer) !== attempt.details.stripeCustomerId
  )
    return;
  await recordTopUpRefund(db, attempt, paymentIntentId, charge.amount_refunded);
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
    const attempt = await findTopUp(db, id);
    if (attempt?.details.auto)
      await stopAutoRefill(
        db,
        attempt,
        "failed",
        "Auto-refill payment failed. Update your card or add credit manually.",
      );
  }
}

export async function reconcileAutoRefills(db: Db, stripe: Stripe) {
  for (const scope of await dueAutoRefills(db)) {
    const attempt = await claimAutoRefill(db, scope);
    const paymentMethod = attempt?.details.paymentMethod;
    if (!attempt || !paymentMethod) continue;
    const { id } = attempt;
    if (
      Date.now() - attempt.createdAt.getTime() >= stripeRetryMs &&
      !attempt.details.paymentIntentId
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
      const intent = attempt.details.paymentIntentId
        ? await stripe.paymentIntents.retrieve(attempt.details.paymentIntentId)
        : await stripe.paymentIntents.create(
            {
              amount: attempt.details.amountCents,
              currency: billingCurrency,
              customer: attempt.details.stripeCustomerId,
              payment_method: paymentMethod,
              allowed_payment_method_types: ["card"],
              off_session: true,
              confirm: true,
              metadata: { [metadataKey]: id },
            },
            { idempotencyKey: `texfolia-auto-refill:${id}` },
          );
      await noteTopUp(db, id, { paymentIntentId: intent.id });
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
      else console.error("Auto-refill will retry", { topUpId: id, error });
    }
  }
}
