import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import type { Db } from "~/db";
import { creditEntry, organization, user } from "~/db/schema";
import { isOrgAdmin } from "~/lib/auth/organization-roles";
import { nanosPerCent } from "~/lib/billing/prepaid-pricing";
import { BillingError } from "~/lib/billing/usage";

import {
  availableCredit,
  type BillingScope,
  lockAccount,
  readAccount,
  updateAccountSettings,
} from "./prepaid.server";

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

export async function readBillingCustomer(db: Db, scope: BillingScope) {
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

  return { name: account.name, email: person?.email };
}

export async function saveBillingCustomer(
  db: Db,
  scope: BillingScope,
  customerId: string,
) {
  const table = scope.organization ? organization : user;
  const [updated] = await db
    .update(table)
    .set({ stripeCustomerId: customerId })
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

export async function findTopUp(
  db: Pick<Db, "select">,
  id: string,
): Promise<TopUp | null> {
  const [row] = await db
    .select({
      accountId: creditEntry.accountId,
      state: creditEntry.state,
      createdAt: creditEntry.createdAt,
      details: creditEntry.details,
    })
    .from(creditEntry)
    .where(
      and(eq(creditEntry.id, topUpKey(id)), eq(creditEntry.kind, "top_up")),
    );
  return row ? { id, ...row, details: row.details as TopUpDetails } : null;
}

export async function noteTopUp(
  db: Pick<Db, "update">,
  id: string,
  note: object,
) {
  await db
    .update(creditEntry)
    .set({
      details: sql`${creditEntry.details} || ${JSON.stringify(note)}::jsonb`,
    })
    .where(eq(creditEntry.id, topUpKey(id)));
}

async function accountScope(
  db: Pick<Db, "select">,
  referenceId: string,
): Promise<BillingScope> {
  const [row] = await db
    .select({ id: organization.id })
    .from(organization)
    .where(eq(organization.id, referenceId));
  return { referenceId, organization: !!row };
}

export type TopUpRequest = {
  id: string;
  amountCents: number;
  savePaymentMethod: boolean;
};

export function reserveTopUp(
  db: Db,
  scope: BillingScope,
  request: TopUpRequest,
  stripeCustomerId: string,
) {
  return db.transaction(async (tx) => {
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

export async function settleTopUp(
  db: Db,
  attempt: TopUp,
  paymentIntentId: string,
  paymentMethod: string | null,
) {
  const scope = await accountScope(db, attempt.accountId);
  await db.transaction(async (tx) => {
    await lockAccount(tx, attempt.accountId);
    const [credited] = await tx
      .update(creditEntry)
      .set({
        state: "settled",
        details: sql`${creditEntry.details} || ${JSON.stringify({ paymentIntentId })}::jsonb`,
      })
      .where(
        and(
          eq(creditEntry.id, topUpKey(attempt.id)),
          sql`${creditEntry.state} <> 'settled'`,
        ),
      )
      .returning({ id: creditEntry.id });
    if (!credited) return;
    const account = await readAccount(tx, scope);
    if (!account) return;
    const balance = await availableCredit(tx, attempt.accountId, new Date());
    const { refill } = account.settings;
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
        paymentMethod && { refillPaymentMethod: paymentMethod }),
    });
  });
}

export async function stopAutoRefill(
  db: Db,
  attempt: TopUp,
  state: "failed" | "review",
  message: string,
) {
  const scope = await accountScope(db, attempt.accountId);
  await db.transaction(async (tx) => {
    await lockAccount(tx, attempt.accountId);
    const [stopped] = await tx
      .update(creditEntry)
      .set({ state })
      .where(
        and(
          eq(creditEntry.id, topUpKey(attempt.id)),
          eq(creditEntry.state, "pending"),
        ),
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

export async function recordTopUpRefund(
  db: Db,
  attempt: TopUp,
  paymentIntentId: string,
  refundedCents: number,
) {
  const { id } = attempt;
  const scope = await accountScope(db, attempt.accountId);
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
      BigInt(Math.min(refundedCents, current.details.amountCents)) *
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

export async function claimAutoRefill(db: Db, scope: BillingScope) {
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

export async function dueAutoRefills(db: Db) {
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
  return rows;
}
