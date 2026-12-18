import { and, desc, eq, gt, inArray, isNull, lte, or, sql } from "drizzle-orm";

import type { Db } from "~/db";
import {
  creditEntry,
  organization,
  project,
  projectNode,
  subscription,
  user,
} from "~/db/schema";
import {
  type AccountSettings,
  parseAccountSettings,
} from "~/lib/auth/account-settings";
import type { ProductPlan } from "~/lib/billing/plans";
import { plans, usagePrices } from "~/lib/billing/plans";
import {
  billingCurrency,
  bytesPerGb,
  type Meter,
  meters,
  msPerHour,
  overageUnits,
  priceHolds,
  scaleCost,
  unitRate,
} from "~/lib/billing/prepaid-pricing";
import { entitledStatuses } from "~/lib/billing/subscription-status";
import { BillingError, nanoDollars } from "~/lib/billing/usage";

export type BillingScope = { referenceId: string; organization: boolean };
type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Period = { plan: ProductPlan; start: Date; end: Date };

export function ownerScope(project: {
  ownerId: string | null;
  organizationId: string | null;
}): BillingScope | null {
  if (project.organizationId)
    return { referenceId: project.organizationId, organization: true };
  return project.ownerId
    ? { referenceId: project.ownerId, organization: false }
    : null;
}

function freePeriod(at: Date): Period {
  const year = at.getUTCFullYear();
  const month = at.getUTCMonth();
  return {
    plan: "free",
    start: new Date(Date.UTC(year, month, 1)),
    end: new Date(Date.UTC(year, month + 1, 1)),
  };
}

export async function billingPeriod(
  db: Pick<Db, "select">,
  scope: BillingScope,
  at: Date,
): Promise<Period> {
  const plan = scope.organization ? "team" : "pro";
  const [paid] = await db
    .select({ start: subscription.periodStart, end: subscription.periodEnd })
    .from(subscription)
    .where(
      and(
        eq(subscription.referenceId, scope.referenceId),
        eq(subscription.plan, plan),
        inArray(subscription.status, [...entitledStatuses]),
        lte(subscription.periodStart, at),
        gt(subscription.periodEnd, at),
      ),
    )
    .orderBy(sql`${subscription.periodStart} desc`)
    .limit(1);
  return paid?.start && paid.end
    ? { plan, start: paid.start, end: paid.end }
    : freePeriod(at);
}

const periodMs = (period: Period) =>
  BigInt(period.end.getTime() - period.start.getTime());

function included(period: Period, meter: Meter) {
  const limits = plans[period.plan].limits.included;
  switch (meter) {
    case "storage":
      return (
        BigInt(Math.round(limits.storageGbMonths * Number(bytesPerGb))) *
        periodMs(period)
      );
    case "compile":
      return BigInt(Math.round(limits.compileHours * Number(msPerHour)));
    case "ai":
      return BigInt(limits.aiTokens);
  }
}

/**
 * Serializes every balance change of one account until the transaction ends.
 * Accounts are users and organizations, which Better Auth owns, so the lock is
 * advisory rather than a row lock.
 */
export async function lockAccount(tx: Transaction, referenceId: string) {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${referenceId}, 0))`,
  );
}

const accountTable = (scope: BillingScope) =>
  scope.organization ? organization : user;

/** The account's server-owned settings and Stripe customer, or null when it is gone. */
export async function readAccount(db: Pick<Db, "select">, scope: BillingScope) {
  const table = accountTable(scope);
  const [row] = await db
    .select({
      settings: table.settings,
      stripeCustomerId: table.stripeCustomerId,
    })
    .from(table)
    .where(eq(table.id, scope.referenceId));
  return row
    ? {
        settings: parseAccountSettings(row.settings),
        stripeCustomerId: row.stripeCustomerId,
      }
    : null;
}

export async function updateAccountSettings(
  db: Pick<Db, "update">,
  scope: BillingScope,
  settings: AccountSettings,
) {
  const table = accountTable(scope);
  await db
    .update(table)
    .set({ settings })
    .where(eq(table.id, scope.referenceId));
}

const settled = eq(creditEntry.state, "settled");
// A request waiting for review keeps its hold until the hold lapses.
const activeHold = (now: Date) =>
  and(
    eq(creditEntry.kind, "usage"),
    inArray(creditEntry.state, ["pending", "review"]),
    gt(creditEntry.holdUntil, now),
  );

function meterPeriod(referenceId: string, start: Date, meter: Meter) {
  return and(
    eq(creditEntry.accountId, referenceId),
    eq(creditEntry.kind, "usage"),
    eq(creditEntry.meter, meter),
    eq(creditEntry.periodStart, start),
  );
}

async function usedUnits(
  tx: Transaction,
  referenceId: string,
  start: Date,
  meter: Meter,
) {
  const [row] = await tx
    .select({ used: sql<string>`coalesce(sum(${creditEntry.units}), 0)` })
    .from(creditEntry)
    .where(and(meterPeriod(referenceId, start, meter), settled));
  return BigInt(row?.used ?? 0);
}

async function activeHolds(
  tx: Transaction,
  referenceId: string,
  start: Date,
  meter: Meter,
  now: Date,
) {
  const rows = await tx
    .select({
      id: creditEntry.id,
      units: creditEntry.units,
      cost: creditEntry.quotedNanos,
      amount: creditEntry.amountNanos,
    })
    .from(creditEntry)
    .where(and(meterPeriod(referenceId, start, meter), activeHold(now)));
  return rows.map((row) => ({
    id: row.id,
    units: row.units ?? 0n,
    cost: row.cost ?? 0n,
    held: -row.amount,
  }));
}

async function updateHolds(
  tx: Transaction,
  holds: ReturnType<typeof priceHolds>,
) {
  for (const hold of holds) {
    if (hold.next !== hold.held)
      await tx
        .update(creditEntry)
        .set({ amountNanos: -hold.next })
        .where(eq(creditEntry.id, hold.id));
  }
}

/** The settled balance less the credit active holds keep. */
export async function availableCredit(
  tx: Pick<Db, "select">,
  referenceId: string,
  now: Date,
) {
  const [row] = await tx
    .select({
      available: sql<string>`coalesce(sum(${creditEntry.amountNanos}), 0)`,
    })
    .from(creditEntry)
    .where(
      and(eq(creditEntry.accountId, referenceId), or(settled, activeHold(now))),
    );
  return BigInt(row?.available ?? 0);
}

export const insufficientCreditMessage =
  "This billing account has insufficient prepaid credit. Add credit in Settings → Billing to continue.";

type UsageQuote = {
  id: string;
  meter: "compile" | "ai";
  units: bigint;
  cost: bigint;
  holdMs: number;
  userId?: string;
  projectId?: string;
  turnId?: string;
  details?: Record<string, unknown>;
};

export async function reservePrepaidUsage(
  tx: Transaction,
  scope: BillingScope,
  quote: UsageQuote,
  { checkOnly = false } = {},
) {
  const { now, period } = await checkpointStorage(tx, scope);
  const limit = included(period, quote.meter);
  const used = await usedUnits(
    tx,
    scope.referenceId,
    period.start,
    quote.meter,
  );
  const holds = await activeHolds(
    tx,
    scope.referenceId,
    period.start,
    quote.meter,
    now,
  );
  const existing = holds.reduce((sum, hold) => sum + hold.held, 0n);
  const available = await availableCredit(tx, scope.referenceId, now);
  const budget = existing + (available > 0n ? available : 0n);
  let units = quote.units;
  const estimate = (units: bigint) =>
    priceHolds(
      [
        ...holds,
        {
          id: quote.id,
          units,
          cost: scaleCost(quote.cost, units, quote.units),
          held: 0n,
        },
      ],
      limit,
      used,
    );
  const total = (options: ReturnType<typeof priceHolds>) =>
    options.reduce((sum, hold) => sum + hold.next, 0n);
  let proposed = estimate(units);
  if (quote.meter === "compile" && total(proposed) > budget) {
    // Find the largest compiler timeout the included time and prepaid balance cover.
    let low = 0n;
    let high = units;
    while (high - low > 1n) {
      const mid = (low + high) / 2n;
      if (total(estimate(mid)) <= budget) low = mid;
      else high = mid;
    }
    units = low;
    proposed = estimate(units);
  }
  if (units === 0n || total(proposed) > budget)
    throw new BillingError(insufficientCreditMessage, 402);
  const held = proposed.find((hold) => hold.id === quote.id)?.next ?? 0n;
  if (!checkOnly) {
    await tx.insert(creditEntry).values({
      id: quote.id,
      accountId: scope.referenceId,
      kind: "usage",
      state: "pending",
      amountNanos: -held,
      meter: quote.meter,
      units,
      includedUnits: limit,
      quotedNanos: scaleCost(quote.cost, units, quote.units),
      periodStart: period.start,
      holdUntil: new Date(now.getTime() + quote.holdMs),
      userId: quote.userId,
      projectId: quote.projectId,
      turnId: quote.turnId,
      details: quote.details,
    });
    await updateHolds(
      tx,
      proposed.filter((hold) => hold.id !== quote.id),
    );
  }
  return { units, incrementalCost: total(proposed) - existing };
}

/**
 * Settles a reservation at what it used, charging the part past the plan's
 * allowance. Settling twice returns the first charge.
 */
export async function settlePrepaidUsage(
  tx: Transaction,
  id: string,
  units: bigint,
  cost: bigint,
  details?: Record<string, unknown>,
) {
  const [entry] = await tx
    .select({ accountId: creditEntry.accountId })
    .from(creditEntry)
    .where(eq(creditEntry.id, id));
  if (!entry) throw new Error("Prepaid usage reservation not found");
  // Both settlement and admission take this lock before reading period totals.
  await lockAccount(tx, entry.accountId);
  const [current] = await tx
    .select()
    .from(creditEntry)
    .where(eq(creditEntry.id, id));
  if (!current?.meter || !current.periodStart)
    throw new Error("Prepaid usage reservation not found");
  if (current.state === "settled") return -current.amountNanos;
  const used = await usedUnits(
    tx,
    current.accountId,
    current.periodStart,
    current.meter,
  );
  const limit = current.includedUnits ?? 0n;
  const overage = overageUnits(limit, used, units);
  const charged = units === 0n ? 0n : scaleCost(cost, overage, units);
  await tx
    .update(creditEntry)
    .set({
      state: "settled",
      units,
      quotedNanos: cost,
      amountNanos: -charged,
      holdUntil: null,
      details: { ...current.details, ...details },
    })
    .where(eq(creditEntry.id, id));
  const holds = await activeHolds(
    tx,
    current.accountId,
    current.periodStart,
    current.meter,
    new Date(),
  );
  await updateHolds(tx, priceHolds(holds, limit, used + units));
  return charged;
}

type StorageCheckpoint = {
  /** Where the last checkpoint stopped charging. */
  through: string;
  /** The billing period current at that checkpoint. */
  period: { start: string; end: string; plan: ProductPlan };
};

async function lastStorageCheckpoint(tx: Transaction, referenceId: string) {
  const [row] = await tx
    .select({ details: creditEntry.details })
    .from(creditEntry)
    .where(
      and(
        eq(creditEntry.accountId, referenceId),
        eq(creditEntry.kind, "usage"),
        eq(creditEntry.meter, "storage"),
      ),
    )
    .orderBy(desc(creditEntry.createdAt), desc(creditEntry.id))
    .limit(1);
  const checkpoint = row?.details?.checkpoint as StorageCheckpoint | undefined;
  return checkpoint
    ? {
        through: new Date(checkpoint.through),
        period: {
          start: new Date(checkpoint.period.start),
          end: new Date(checkpoint.period.end),
          plan: checkpoint.period.plan,
        },
      }
    : null;
}

/**
 * Charges the account's stored bytes since the last checkpoint, segment by
 * billing period, and records this one. Locks the account first.
 */
export async function checkpointStorage(tx: Transaction, scope: BillingScope) {
  await lockAccount(tx, scope.referenceId);
  const last = await lastStorageCheckpoint(tx, scope.referenceId);
  const now = new Date(Math.max(Date.now(), last?.through.getTime() ?? 0));
  const period = await billingPeriod(tx, scope, now);
  const checkpoint: StorageCheckpoint = {
    through: now.toISOString(),
    period: {
      start: period.start.toISOString(),
      end: period.end.toISOString(),
      plan: period.plan,
    },
  };
  // `created_at` is the checkpoint, not the transaction's start, so the
  // latest entry is always the latest checkpoint.
  const record = (
    start: number,
    end: number,
    values: { active: Period; bytes: bigint; units: bigint; charged: bigint },
  ) =>
    tx
      .insert(creditEntry)
      .values({
        id: `storage:${scope.referenceId}:${start}-${end}`,
        createdAt: now,
        accountId: scope.referenceId,
        kind: "usage",
        meter: "storage",
        units: values.units,
        includedUnits: included(values.active, "storage"),
        quotedNanos: 0n,
        amountNanos: -values.charged,
        periodStart: values.active.start,
        details: { bytes: String(values.bytes), checkpoint },
      })
      .onConflictDoNothing();
  if (!last || last.through >= now) {
    await record(now.getTime(), now.getTime(), {
      active: period,
      bytes: 0n,
      units: 0n,
      charged: 0n,
    });
    return { now, period };
  }
  const [total] = await tx
    .select({
      bytes: sql<string>`coalesce(sum(${projectNode.sizeBytes}), 0)`,
    })
    .from(project)
    .innerJoin(projectNode, eq(project.id, projectNode.projectId))
    .where(
      and(
        scope.organization
          ? eq(project.organizationId, scope.referenceId)
          : eq(project.ownerId, scope.referenceId),
        isNull(projectNode.deletedAt),
      ),
    );
  const bytes = BigInt(total?.bytes ?? 0);
  const previous = last.period;
  let start = last.through.getTime();
  while (start < now.getTime()) {
    const previousApplies =
      start < previous.end.getTime() &&
      (start < period.start.getTime() || period.plan === "free");
    const active = previousApplies
      ? previous
      : start >= period.start.getTime()
        ? period
        : freePeriod(new Date(start));
    const end = Math.min(
      now.getTime(),
      active.end.getTime(),
      start < period.start.getTime() &&
        (!previousApplies || period.plan !== "free")
        ? period.start.getTime()
        : Infinity,
    );
    const units = bytes * BigInt(end - start);
    const limit = included(active, "storage");
    const used = await usedUnits(
      tx,
      scope.referenceId,
      active.start,
      "storage",
    );
    const charged = scaleCost(
      unitRate(usagePrices.storagePerGbMonthUsd),
      overageUnits(limit, used, units),
      bytesPerGb * periodMs(active),
    );
    await record(start, end, { active, bytes, units, charged });
    start = end;
  }
  return { now, period };
}

// Call before changing stored bytes, inside the source metadata transaction.
export async function trackStorageChange(
  tx: Transaction,
  ...scopes: (BillingScope | null)[]
) {
  const distinct = new Map(
    scopes.flatMap((scope) => (scope ? [[scope.referenceId, scope]] : [])),
  );
  for (const id of [...distinct.keys()].sort()) {
    const scope = distinct.get(id);
    if (scope) await checkpointStorage(tx, scope);
  }
}

const topUpStatus = {
  pending: "pending",
  settled: "paid",
  failed: "failed",
  review: "review",
} as const;

export async function getPrepaidOverview(
  db: Db,
  scope: BillingScope,
  topUpId?: string,
) {
  return db.transaction(async (tx) => {
    const { now, period } = await checkpointStorage(tx, scope);
    const account = await readAccount(tx, scope);
    const balance = await availableCredit(tx, scope.referenceId, now);
    const usage = [];
    for (const meter of meters) {
      const limit = included(period, meter);
      const used = await usedUnits(tx, scope.referenceId, period.start, meter);
      const divisor =
        meter === "storage"
          ? bytesPerGb * periodMs(period)
          : meter === "compile"
            ? msPerHour
            : 1n;
      usage.push({
        meter,
        included: Number(limit) / Number(divisor),
        used: Number(used) / Number(divisor),
        remaining: Number(limit > used ? limit - used : 0n) / Number(divisor),
      });
    }
    const recentDebits = await tx
      .select({
        id: creditEntry.id,
        // Usage entries always have a meter.
        meter: sql<Meter>`${creditEntry.meter}`,
        nanos: creditEntry.amountNanos,
        at: creditEntry.createdAt,
      })
      .from(creditEntry)
      .where(
        and(
          eq(creditEntry.accountId, scope.referenceId),
          eq(creditEntry.kind, "usage"),
          settled,
          sql`${creditEntry.amountNanos} < 0`,
        ),
      )
      .orderBy(desc(creditEntry.createdAt))
      .limit(20);
    const [topUp] = topUpId
      ? await tx
          .select({ state: creditEntry.state })
          .from(creditEntry)
          .where(
            and(
              eq(creditEntry.id, `top_up:${topUpId}`),
              eq(creditEntry.accountId, scope.referenceId),
            ),
          )
      : [];
    const settings = account?.settings;
    return {
      topUpStatus: topUp ? topUpStatus[topUp.state] : null,
      currency: billingCurrency,
      plan: period.plan,
      resetsAt: period.end,
      available: Number(balance) / nanoDollars,
      usage,
      storageRate:
        Number(unitRate(usagePrices.storagePerGbMonthUsd)) / nanoDollars,
      compileRate:
        Number(unitRate(usagePrices.compilePerHourUsd)) / nanoDollars,
      refillThresholdCents: settings?.refill?.thresholdCents ?? null,
      refillAmountCents: settings?.refill?.amountCents ?? null,
      canRefill: !!settings?.refillPaymentMethod,
      refillError: settings?.refillError ?? null,
      recentDebits: recentDebits.map(({ nanos, ...row }) => ({
        ...row,
        amount: Number(-nanos) / nanoDollars,
      })),
    };
  });
}

/** Checkpoints storage for the owners that went longest without one. */
export async function reconcileStorage(db: Db) {
  const { rows } = await db.execute<{
    referenceId: string;
    organization: boolean;
  }>(sql`
    with owners as (
      select distinct owner_id as reference_id, false as organization from ${project} where owner_id is not null
      union all
      select distinct organization_id, true from ${project} where organization_id is not null
    )
    select owners.reference_id as "referenceId", owners.organization
    from owners
    left join lateral (
      select max(${creditEntry.createdAt}) as checked from ${creditEntry}
      where ${creditEntry.accountId} = owners.reference_id
        and ${creditEntry.kind} = 'usage' and ${creditEntry.meter} = 'storage'
    ) last on true
    order by last.checked nulls first, owners.reference_id
    limit 500
  `);
  for (const scope of rows)
    await db.transaction((tx) => checkpointStorage(tx, scope));
}
