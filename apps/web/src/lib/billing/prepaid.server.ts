import type { ProductPlan } from "@texfolia/contracts/plans";
import type { Db } from "@texfolia/db";
import {
  prepaidAccount,
  prepaidUsage,
  project,
  projectNode,
  subscription,
} from "@texfolia/db/schema";
import { and, eq, gt, inArray, isNull, lte, sql } from "drizzle-orm";

import {
  billingCurrency,
  bytesPerGb,
  type Meter,
  meters,
  msPerHour,
  overageUnits,
  priceHolds,
  type PrepaidPricing,
  prepaidPricing,
  scaleCost,
  unitRate,
} from "./prepaid-pricing";
import { entitledStatuses } from "./subscription-status";
import { BillingError, nanoDollars } from "./usage";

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

function included(pricing: PrepaidPricing, period: Period, meter: Meter) {
  const limits = pricing.plans[period.plan];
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

export async function lockPrepaidAccount(tx: Transaction, scope: BillingScope) {
  await tx.insert(prepaidAccount).values(scope).onConflictDoNothing();
  const [account] = await tx
    .select()
    .from(prepaidAccount)
    .where(eq(prepaidAccount.referenceId, scope.referenceId))
    .for("update");
  if (!account || account.organization !== scope.organization)
    throw new Error("Invalid prepaid billing account");
  return account;
}

function meterPeriod(referenceId: string, start: Date, meter: Meter) {
  return and(
    eq(prepaidUsage.referenceId, referenceId),
    eq(prepaidUsage.periodStart, start),
    eq(prepaidUsage.meter, meter),
  );
}

async function usedUnits(
  tx: Transaction,
  referenceId: string,
  start: Date,
  meter: Meter,
) {
  const [row] = await tx
    .select({
      used: sql<string>`coalesce(sum(${prepaidUsage.usedUnits}), 0)`,
    })
    .from(prepaidUsage)
    .where(meterPeriod(referenceId, start, meter));
  return BigInt(row?.used ?? 0);
}

function activeHolds(
  tx: Transaction,
  referenceId: string,
  start: Date,
  meter: Meter,
  now: Date,
) {
  return tx
    .select({
      id: prepaidUsage.id,
      units: prepaidUsage.reservedUnits,
      cost: prepaidUsage.quotedNanos,
      held: prepaidUsage.heldNanos,
    })
    .from(prepaidUsage)
    .where(
      and(
        meterPeriod(referenceId, start, meter),
        isNull(prepaidUsage.usedUnits),
        gt(prepaidUsage.holdUntil, now),
      ),
    );
}

async function updateHolds(
  tx: Transaction,
  holds: ReturnType<typeof priceHolds>,
) {
  for (const hold of holds) {
    if (hold.next !== hold.held)
      await tx
        .update(prepaidUsage)
        .set({ heldNanos: hold.next })
        .where(eq(prepaidUsage.id, hold.id));
  }
}

export async function availableCredit(
  tx: Transaction,
  referenceId: string,
  now: Date,
) {
  const [row] = await tx
    .select({
      available: sql<string>`${prepaidAccount.balanceNanos} - coalesce((
        select sum(${prepaidUsage.heldNanos}) from ${prepaidUsage}
        where ${prepaidUsage.referenceId} = ${prepaidAccount.referenceId}
          and ${prepaidUsage.usedUnits} is null and ${prepaidUsage.holdUntil} > ${now.toISOString()}::timestamptz
      ), 0)`,
    })
    .from(prepaidAccount)
    .where(eq(prepaidAccount.referenceId, referenceId));
  return BigInt(row?.available ?? 0);
}

export const insufficientCreditMessage =
  "This billing account has insufficient prepaid credit. Add credit in Settings → Billing to continue.";

type UsageQuote = {
  id: string;
  sourceId: string;
  meter: "compile" | "ai";
  units: bigint;
  cost: bigint;
  holdMs: number;
};

export async function reservePrepaidUsage(
  tx: Transaction,
  scope: BillingScope,
  pricing: PrepaidPricing,
  quote: UsageQuote,
  { checkOnly = false } = {},
) {
  const { account, now, period } = await checkpointStorage(tx, scope, pricing);
  const limit = included(pricing, period, quote.meter);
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
  const available = await availableCredit(tx, account.referenceId, now);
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
    await tx.insert(prepaidUsage).values({
      id: quote.id,
      sourceId: quote.sourceId,
      referenceId: scope.referenceId,
      meter: quote.meter,
      periodStart: period.start,
      includedUnits: limit,
      reservedUnits: units,
      quotedNanos: scaleCost(quote.cost, units, quote.units),
      heldNanos: held,
      holdUntil: new Date(now.getTime() + quote.holdMs),
    });
    await updateHolds(
      tx,
      proposed.filter((hold) => hold.id !== quote.id),
    );
  }
  return { units, incrementalCost: total(proposed) - existing };
}

async function debit(tx: Transaction, referenceId: string, nanos: bigint) {
  if (nanos === 0n) return;
  await tx
    .update(prepaidAccount)
    .set({ balanceNanos: sql`${prepaidAccount.balanceNanos} - ${nanos}` })
    .where(eq(prepaidAccount.referenceId, referenceId));
}

export async function settlePrepaidUsage(
  tx: Transaction,
  id: string,
  units: bigint,
  cost: bigint,
  details?: Record<string, string | number | null>,
) {
  const [entry] = await tx
    .select()
    .from(prepaidUsage)
    .where(eq(prepaidUsage.id, id));
  if (!entry) throw new Error("Prepaid usage reservation not found");
  // Both settlement and admission take this lock before reading period totals.
  await tx
    .select({ referenceId: prepaidAccount.referenceId })
    .from(prepaidAccount)
    .where(eq(prepaidAccount.referenceId, entry.referenceId))
    .for("update");
  const [current] = await tx
    .select({ debit: prepaidUsage.debitedNanos })
    .from(prepaidUsage)
    .where(eq(prepaidUsage.id, id));
  if (current?.debit != null) return current.debit;
  const used = await usedUnits(
    tx,
    entry.referenceId,
    entry.periodStart,
    entry.meter,
  );
  const overage = overageUnits(entry.includedUnits, used, units);
  const charged = units === 0n ? 0n : scaleCost(cost, overage, units);
  await tx
    .update(prepaidUsage)
    .set({
      usedUnits: units,
      overageUnits: overage,
      debitedNanos: charged,
      details,
    })
    .where(eq(prepaidUsage.id, id));
  await debit(tx, entry.referenceId, charged);
  const holds = await activeHolds(
    tx,
    entry.referenceId,
    entry.periodStart,
    entry.meter,
    new Date(),
  );
  await updateHolds(tx, priceHolds(holds, entry.includedUnits, used + units));
  return charged;
}

export async function checkpointStorage(
  tx: Transaction,
  scope: BillingScope,
  pricing: PrepaidPricing,
) {
  const account = await lockPrepaidAccount(tx, scope);
  const now = new Date(
    Math.max(Date.now(), account.storageThrough?.getTime() ?? 0),
  );
  const period = await billingPeriod(tx, scope, now);
  const previous =
    account.storagePeriodStart &&
    account.storagePeriodEnd &&
    account.storagePlan
      ? {
          start: account.storagePeriodStart,
          end: account.storagePeriodEnd,
          plan: account.storagePlan,
        }
      : null;
  if (account.storageThrough && account.storageThrough < now) {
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
    let start = account.storageThrough.getTime();
    while (bytes > 0n && start < now.getTime()) {
      const previousApplies =
        previous &&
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
      const quantity = bytes * BigInt(end - start);
      const limit = included(pricing, active, "storage");
      const used = await usedUnits(
        tx,
        scope.referenceId,
        active.start,
        "storage",
      );
      const overage = overageUnits(limit, used, quantity);
      const charged = scaleCost(
        unitRate(pricing.storage.costPerGbMonthUsd, pricing.storage.markupBps),
        overage,
        bytesPerGb * periodMs(active),
      );
      await tx.insert(prepaidUsage).values({
        id: `storage:${scope.referenceId}:${start}`,
        sourceId: new Date(start).toISOString(),
        details: { bytes: String(bytes), end: new Date(end).toISOString() },
        referenceId: scope.referenceId,
        meter: "storage",
        periodStart: active.start,
        includedUnits: limit,
        reservedUnits: 0n,
        heldNanos: 0n,
        usedUnits: quantity,
        overageUnits: overage,
        debitedNanos: charged,
      });
      await debit(tx, scope.referenceId, charged);
      start = end;
    }
  }
  await tx
    .update(prepaidAccount)
    .set({
      storageThrough: now,
      storagePeriodStart: period.start,
      storagePeriodEnd: period.end,
      storagePlan: period.plan,
    })
    .where(eq(prepaidAccount.referenceId, scope.referenceId));
  return { account, now, period };
}

// Call before changing stored bytes, inside the source metadata transaction.
export async function trackStorageChange(
  tx: Transaction,
  ...scopes: (BillingScope | null)[]
) {
  const pricing = prepaidPricing();
  if (!pricing) return;
  const distinct = new Map(
    scopes.flatMap((scope) => (scope ? [[scope.referenceId, scope]] : [])),
  );
  for (const id of [...distinct.keys()].sort()) {
    const scope = distinct.get(id);
    if (scope) await checkpointStorage(tx, scope, pricing);
  }
}

export async function getPrepaidOverview(
  db: Db,
  scope: BillingScope,
  pricing: PrepaidPricing,
  topUpId?: string,
) {
  return db.transaction(async (tx) => {
    const { account, now, period } = await checkpointStorage(
      tx,
      scope,
      pricing,
    );
    const balance = await availableCredit(tx, account.referenceId, now);
    const usage = [];
    for (const meter of meters) {
      const limit = included(pricing, period, meter);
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
        id: prepaidUsage.id,
        meter: prepaidUsage.meter,
        sourceId: prepaidUsage.sourceId,
        nanos: prepaidUsage.debitedNanos,
        at: prepaidUsage.createdAt,
      })
      .from(prepaidUsage)
      .where(
        and(
          eq(prepaidUsage.referenceId, scope.referenceId),
          gt(prepaidUsage.debitedNanos, 0n),
        ),
      )
      .orderBy(sql`${prepaidUsage.createdAt} desc`)
      .limit(20);
    const topUp = topUpId
      ? await tx.query.prepaidTopUp.findFirst({
          columns: { state: true },
          where: { id: topUpId, referenceId: scope.referenceId },
        })
      : null;
    return {
      topUpStatus: topUp?.state ?? null,
      currency: billingCurrency,
      plan: period.plan,
      resetsAt: period.end,
      available: Number(balance) / nanoDollars,
      usage,
      storageRate:
        Number(
          unitRate(
            pricing.storage.costPerGbMonthUsd,
            pricing.storage.markupBps,
          ),
        ) / nanoDollars,
      compileRate:
        Number(
          unitRate(pricing.compile.costPerHourUsd, pricing.compile.markupBps),
        ) / nanoDollars,
      refillThresholdCents: account.refillThresholdCents,
      refillAmountCents: account.refillAmountCents,
      canRefill: account.refillPaymentMethod !== null,
      refillError: account.refillError,
      recentDebits: recentDebits.map(({ nanos, ...row }) => ({
        ...row,
        amount: Number(nanos) / nanoDollars,
      })),
    };
  });
}

export async function reconcileStorage(db: Db, pricing: PrepaidPricing) {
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
    from owners left join ${prepaidAccount} using (reference_id)
    order by storage_through nulls first, owners.reference_id
    limit 500
  `);
  for (const scope of rows)
    await db.transaction((tx) => checkpointStorage(tx, scope, pricing));
}
