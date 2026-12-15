import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type Stripe from "stripe";
import * as v from "valibot";

import type { Db } from "~/db";
import { creditEntry, organization, user } from "~/db/schema";
import { isOrgAdmin } from "~/lib/auth/organization-roles";
import { env as serverEnv } from "~/server-env";

import { billingCurrency, nanosPerCent } from "./prepaid-pricing";
import {
  availableCredit,
  type BillingScope,
  lockAccount,
  readAccount,
  updateAccountSettings,
} from "./prepaid.server";
import { getStripeClient } from "./stripe";
import { BillingError } from "./usage";

/** What a top-up entry keeps about its payment. */
type TopUpDetails = {
  amountCents: number;
  auto: boolean;
  savePaymentMethod: boolean;
  stripeCustomerId: string;
  paymentMethod?: string;
  sessionId?: string;
  paymentIntentId?: string;
};
type TopUp = {
  id: string;
  accountId: string;
  state: "pending" | "settled" | "failed" | "review";
  createdAt: Date;
  details: TopUpDetails;
};
const metadataKey = "texfolia_prepaid_top_up";
const stripeRetryMs = 23 * 60 * 60_000;

export async function requirePrepaidManager(
  db: Db,
  userId: string,
  organizationId?: string,
): Promise<BillingScope> {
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

const topUpKey = (id: string) => `top_up:${id}`;

async function findTopUp(
  db: Pick<Db, "select">,
  id: string,
): Promise<TopUp | null> {
  const [row] = await db
    .select({
      id: creditEntry.id,
      accountId: creditEntry.accountId,
      state: creditEntry.state,
      createdAt: creditEntry.createdAt,
      details: creditEntry.details,
    })
    .from(creditEntry)
    .where(
      and(eq(creditEntry.id, topUpKey(id)), eq(creditEntry.kind, "top_up")),
    );
  return row ? { ...row, details: row.details as TopUpDetails } : null;
}

async function noteTopUp(db: Pick<Db, "update">, id: string, note: object) {
  await db
    .update(creditEntry)
    .set({
      details: sql`${creditEntry.details} || ${JSON.stringify(note)}::jsonb`,
    })
    .where(eq(creditEntry.id, topUpKey(id)));
}

const accountScope = (
  topUp: TopUp,
  organizationAccount: boolean,
): BillingScope => ({
  referenceId: topUp.accountId,
  organization: organizationAccount,
});

async function isOrganization(db: Pick<Db, "select">, id: string) {
  const [row] = await db
    .select({ id: organization.id })
    .from(organization)
    .where(eq(organization.id, id));
  return !!row;
}

export async function startTopUp(
  db: Db,
  scope: BillingScope,
  request: { id: string; amountCents: number; savePaymentMethod: boolean },
  client?: Stripe,
) {
  const stripe =
    client ?? (await getStripeClient(serverEnv.STRIPE_SECRET_KEY ?? ""));
  const stripeCustomerId = await billingCustomer(db, scope, stripe);
  const attempt = await db.transaction(async (tx) => {
    await lockAccount(tx, scope.referenceId);
    await tx
      .insert(creditEntry)
      .values({
        id: topUpKey(request.id),
        accountId: scope.referenceId,
        kind: "top_up",
        state: "pending",
        amountNanos: BigInt(request.amountCents) * nanosPerCent,
        details: {
          amountCents: request.amountCents,
          auto: false,
          savePaymentMethod: request.savePaymentMethod,
          stripeCustomerId,
        } satisfies TopUpDetails,
      })
      .onConflictDoNothing();
    const row = await findTopUp(tx, request.id);
    if (
      !row ||
      row.details.auto ||
      row.accountId !== scope.referenceId ||
      row.details.amountCents !== request.amountCents ||
      row.details.savePaymentMethod !== request.savePaymentMethod
    )
      throw new BillingError("This top-up reference is already in use.", 409);
    return row;
  });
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

async function pendingAutoRefill(
  db: Pick<Db, "select">,
  accountId: string,
  states: ("pending" | "review")[],
) {
  const [row] = await db
    .select({ id: creditEntry.id, state: creditEntry.state })
    .from(creditEntry)
    .where(
      and(
        eq(creditEntry.accountId, accountId),
        eq(creditEntry.kind, "top_up"),
        inArray(creditEntry.state, states),
        sql`${creditEntry.details} ->> 'auto' = 'true'`,
      ),
    );
  return row ?? null;
}

export async function saveAutoRefill(
  db: Db,
  scope: BillingScope,
  settings: { thresholdCents: number; amountCents: number } | null,
) {
  await db.transaction(async (tx) => {
    await lockAccount(tx, scope.referenceId);
    const account = await readAccount(tx, scope);
    if (!account) throw new BillingError("Billing account not found.", 404);
    if (
      settings &&
      (await pendingAutoRefill(tx, scope.referenceId, ["review"]))
    )
      throw new BillingError(
        "A previous auto-refill needs billing review. You can still add credit manually.",
        409,
      );
    if (settings && !account.settings.refillPaymentMethod)
      throw new BillingError(
        "Save a card during a manual top-up before enabling auto-refill.",
        400,
      );
    await updateAccountSettings(tx, scope, {
      ...account.settings,
      refill: settings,
      refillError: null,
      refillArmed: true,
    });
  });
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
  const scope = accountScope(
    attempt,
    await isOrganization(db, attempt.accountId),
  );
  await db.transaction(async (tx) => {
    await lockAccount(tx, attempt.accountId);
    const [credited] = await tx
      .update(creditEntry)
      .set({
        state: "settled",
        details: sql`${creditEntry.details} || ${JSON.stringify({ paymentIntentId: intent.id })}::jsonb`,
      })
      .where(
        and(
          eq(creditEntry.id, topUpKey(id)),
          sql`${creditEntry.state} <> 'settled'`,
        ),
      )
      .returning({ id: creditEntry.id });
    if (!credited) return;
    const account = await readAccount(tx, scope);
    if (!account) return;
    const balance = await availableCredit(tx, attempt.accountId, new Date());
    const { refill } = account.settings;
    const method = stripeId(intent.payment_method);
    await updateAccountSettings(tx, scope, {
      ...account.settings,
      // Re-armed once the balance clears the threshold; an automatic top-up
      // that leaves it below stays disarmed rather than charge again.
      refillArmed:
        !refill || balance > BigInt(refill.thresholdCents) * nanosPerCent
          ? true
          : attempt.details.auto
            ? false
            : account.settings.refillArmed,
      ...(attempt.details.savePaymentMethod &&
        intent.setup_future_usage === "off_session" &&
        method && { refillPaymentMethod: method }),
    });
  });
}

async function stopAutoRefill(
  db: Db,
  attempt: TopUp,
  state: "failed" | "review",
  message: string,
) {
  const scope = accountScope(
    attempt,
    await isOrganization(db, attempt.accountId),
  );
  await db.transaction(async (tx) => {
    await lockAccount(tx, attempt.accountId);
    const [stopped] = await tx
      .update(creditEntry)
      .set({ state })
      .where(
        and(eq(creditEntry.id, attempt.id), eq(creditEntry.state, "pending")),
      )
      .returning({ id: creditEntry.id });
    const account = stopped && (await readAccount(tx, scope));
    if (account)
      await updateAccountSettings(tx, scope, {
        ...account.settings,
        refill: null,
        refillError: message,
      });
  });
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
  const scope = accountScope(
    attempt,
    await isOrganization(db, attempt.accountId),
  );
  await db.transaction(async (tx) => {
    await lockAccount(tx, attempt.accountId);
    const current = await findTopUp(tx, id);
    if (
      !current ||
      (current.details.paymentIntentId &&
        current.details.paymentIntentId !== paymentIntentId)
    )
      return;
    // One refund entry per top-up holds everything refunded so far.
    const refunded =
      BigInt(Math.min(charge.amount_refunded, current.details.amountCents)) *
      nanosPerCent;
    const [previous] = await tx
      .select({ amount: creditEntry.amountNanos })
      .from(creditEntry)
      .where(eq(creditEntry.id, `refund:${id}`));
    if (refunded <= -(previous?.amount ?? 0n)) return;
    await tx
      .insert(creditEntry)
      .values({
        id: `refund:${id}`,
        accountId: attempt.accountId,
        kind: "refund",
        amountNanos: -refunded,
        details: { topUpId: id, paymentIntentId },
      })
      .onConflictDoUpdate({
        target: creditEntry.id,
        set: { amountNanos: -refunded },
      });
    await noteTopUp(tx, id, { paymentIntentId });
    const account = await readAccount(tx, scope);
    if (account)
      await updateAccountSettings(tx, scope, {
        ...account.settings,
        refillArmed: false,
      });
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

async function claimAutoRefill(db: Db, scope: BillingScope) {
  return db.transaction(async (tx) => {
    await lockAccount(tx, scope.referenceId);
    const account = await readAccount(tx, scope);
    const refill = account?.settings.refill;
    const paymentMethod = account?.settings.refillPaymentMethod;
    if (!account?.stripeCustomerId || !paymentMethod || !refill) return null;
    const pending = await pendingAutoRefill(tx, scope.referenceId, [
      "pending",
      "review",
    ]);
    if (pending)
      return pending.state === "pending"
        ? findTopUp(tx, pending.id.slice("top_up:".length))
        : null;
    const balance = await availableCredit(tx, scope.referenceId, new Date());
    if (
      !account.settings.refillArmed ||
      balance > BigInt(refill.thresholdCents) * nanosPerCent
    )
      return null;
    const id = crypto.randomUUID();
    await tx.insert(creditEntry).values({
      id: topUpKey(id),
      accountId: scope.referenceId,
      kind: "top_up",
      state: "pending",
      amountNanos: BigInt(refill.amountCents) * nanosPerCent,
      details: {
        amountCents: refill.amountCents,
        auto: true,
        savePaymentMethod: false,
        stripeCustomerId: account.stripeCustomerId,
        paymentMethod,
      } satisfies TopUpDetails,
    });
    return findTopUp(tx, id);
  });
}

/** Accounts whose auto-refill is due, or has a payment in flight. */
export async function reconcileAutoRefills(db: Db, stripe: Stripe) {
  const { rows } = await db.execute<BillingScope>(sql`
    with accounts as (
      select ${user.id} as id, false as organization, ${user.settings} as settings from ${user}
      where ${user.settings} -> 'refill' is not null and ${user.settings} -> 'refill' <> 'null'
      union all
      select ${organization.id}, true, ${organization.settings} from ${organization}
      where ${organization.settings} -> 'refill' is not null and ${organization.settings} -> 'refill' <> 'null'
    )
    select accounts.id as "referenceId", accounts.organization from accounts
    where exists (
      select 1 from ${creditEntry}
      where ${creditEntry.accountId} = accounts.id and ${creditEntry.kind} = 'top_up'
        and ${creditEntry.state} = 'pending' and ${creditEntry.details} ->> 'auto' = 'true'
    ) or (
      coalesce((accounts.settings ->> 'refillArmed')::boolean, true)
      and (
        select coalesce(sum(${creditEntry.amountNanos}), 0) from ${creditEntry}
        where ${creditEntry.accountId} = accounts.id and (
          ${creditEntry.state} = 'settled'
          or (${creditEntry.kind} = 'usage' and ${creditEntry.state} = 'pending' and ${creditEntry.holdUntil} > now())
        )
      ) <= (accounts.settings -> 'refill' ->> 'thresholdCents')::bigint * ${nanosPerCent}
    )
    order by accounts.id limit 25
  `);
  for (const scope of rows) {
    const attempt = await claimAutoRefill(db, scope);
    const paymentMethod = attempt?.details.paymentMethod;
    if (!attempt || !paymentMethod) continue;
    const id = attempt.id.slice("top_up:".length);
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
