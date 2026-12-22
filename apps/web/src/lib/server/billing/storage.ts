import { and, desc, eq, sql } from "drizzle-orm";
import * as v from "valibot";

import {
  getAvailablePrepaidBalanceNanos,
  getMeterSettings,
  getOrganizationPlanTier,
  getOrganizationStorageBytes,
  startOfCurrentBillingMonth,
} from "#lib/server/billing/ledger.ts";
import {
  bytesPerGb,
  includedLimits,
  storageNanosPerGbMonth,
} from "#lib/server/billing/pricing.ts";
import type { DbConnection } from "#lib/server/db/index.ts";
import { creditEntry } from "#lib/server/db/schema.ts";

const checkpointSchema = v.object({
  observedAt: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
  overageBytes: v.pipe(v.string(), v.regex(/^\d+$/)),
});

function nextMonth(month: Date) {
  return Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1);
}

function price(byteMilliseconds: bigint, month: Date) {
  const denominator = bytesPerGb * BigInt(nextMonth(month) - month.getTime());
  return (
    (byteMilliseconds * storageNanosPerGbMonth + denominator - 1n) / denominator
  );
}

function excess(bytes: bigint, included: bigint) {
  return bytes > included ? bytes - included : 0n;
}

// Call inside the same transaction and organization wallet lock as the storage change.
export async function accountForStorage(
  db: DbConnection,
  organizationId: string,
  changeBytes = 0n,
  now = new Date(),
): Promise<
  | { ok: true; settledNanos: bigint; fullyFunded: boolean }
  | { ok: false; status: 402; error: string }
> {
  const [caps, bytes, plan, [pending]] = await Promise.all([
    getMeterSettings(db, organizationId),
    getOrganizationStorageBytes(db, organizationId),
    getOrganizationPlanTier(db, organizationId),
    db
      .select()
      .from(creditEntry)
      .where(
        and(
          eq(creditEntry.accountId, organizationId),
          eq(creditEntry.meter, "storage"),
          eq(creditEntry.state, "pending"),
        ),
      )
      .orderBy(desc(creditEntry.periodStart))
      .limit(1),
  ]);

  if (
    changeBytes > 0n &&
    caps.storageBytes != null &&
    bytes + changeBytes > BigInt(caps.storageBytes)
  ) {
    return {
      ok: false,
      status: 402,
      error: "Organization storage limit reached.",
    };
  }

  const included = BigInt(includedLimits(plan).storageBytes);
  const projected = excess(bytes + changeBytes, included);
  const checkpoint = pending
    ? v.parse(checkpointSchema, pending.details)
    : undefined;
  const currentTime = Math.max(now.getTime(), checkpoint?.observedAt ?? 0);
  const month = startOfCurrentBillingMonth(new Date(currentTime));
  const id = `storage:${organizationId}:${month.toISOString().slice(0, 7)}`;
  if (!pending && projected === 0n)
    return { ok: true, settledNanos: 0n, fullyFunded: true };

  let accrued = 0n;
  let oldHold = 0n;
  let settledNanos = 0n;
  let closedPeriod: { id: string; units: bigint; cost: bigint } | undefined;
  if (pending && checkpoint) {
    const previousOverage = BigInt(checkpoint.overageBytes);
    const elapsed = (end: number) =>
      BigInt(Math.max(0, end - checkpoint.observedAt));
    const previousMonth = pending.periodStart;
    if (!previousMonth)
      throw new Error("Storage reservation is missing its billing month.");
    oldHold = -pending.amountNanos;
    if (previousMonth.getTime() === month.getTime()) {
      accrued = (pending.units ?? 0n) + previousOverage * elapsed(currentTime);
    } else {
      const usage =
        (pending.units ?? 0n) +
        previousOverage * elapsed(nextMonth(previousMonth));
      const cost = price(usage, previousMonth);
      settledNanos = cost < -pending.amountNanos ? cost : -pending.amountNanos;
      closedPeriod = { id: pending.id, units: usage, cost };
      accrued = previousOverage * BigInt(currentTime - month.getTime());
    }
  }

  const desiredHold = price(
    accrued + projected * BigInt(nextMonth(month) - currentTime),
    month,
  );
  const wallet =
    (await getAvailablePrepaidBalanceNanos(db, organizationId, now)) +
    oldHold -
    settledNanos;
  const funded = wallet > 0n ? wallet : 0n;
  if (changeBytes > 0n && projected > 0n && desiredHold > funded) {
    return {
      ok: false,
      status: 402,
      error:
        "Add prepaid credit to store more than the included storage allowance.",
    };
  }

  if (closedPeriod) {
    await db
      .update(creditEntry)
      .set({
        state: "settled",
        units: closedPeriod.units,
        quotedNanos: closedPeriod.cost,
        amountNanos: -settledNanos,
        holdUntil: null,
      })
      .where(eq(creditEntry.id, closedPeriod.id));
  }

  if (projected === 0n && accrued === 0n && (!oldHold || closedPeriod)) {
    if (pending?.id === id)
      await db.delete(creditEntry).where(eq(creditEntry.id, id));
    return { ok: true, settledNanos, fullyFunded: true };
  }

  const values = {
    amountNanos: -(desiredHold < funded ? desiredHold : funded),
    units: accrued,
    includedUnits: 0n,
    quotedNanos: price(accrued, month),
    details: { observedAt: currentTime, overageBytes: projected.toString() },
  };
  await db
    .insert(creditEntry)
    .values({
      ...values,
      id,
      accountId: organizationId,
      kind: "usage",
      state: "pending",
      meter: "storage",
      periodStart: month,
    })
    .onConflictDoUpdate({ target: creditEntry.id, set: values });

  return { ok: true, settledNanos, fullyFunded: desiredHold <= funded };
}

// Scan organizations with paid storage or a hold to settle, including inactive accounts.
export async function listStorageAccounts(
  db: DbConnection,
  after: string,
  limit: number,
) {
  const included = includedLimits("free").storageBytes;
  const rows = await db.execute<{ id: string }>(sql`
    select o.id
    from organization o
    where o.id > ${after} and (
      exists (select 1 from credit_entry c where c.account_id = o.id and c.meter = 'storage' and c.state = 'pending')
      or (select sum(n.size_bytes) from project p join project_node n on n.project_id = p.id
        where p.organization_id = o.id and p.deleted_at is null and n.deleted_at is null) > ${included}
    )
    order by o.id
    limit ${limit}
  `);
  return rows.rows;
}
