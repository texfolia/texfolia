import { and, eq, sql } from "drizzle-orm";

import { plans } from "#lib/billing/pricing.ts";
import {
  getAvailablePrepaidBalanceNanos,
  getMeterSettings,
  getOrganizationPlan,
  getOrganizationStorageBytes,
  startOfCurrentBillingMonth,
} from "#lib/server/billing/ledger.ts";
import type { Db } from "#lib/server/db/index.ts";
import { creditEntry } from "#lib/server/db/schema.ts";
import { resolveUserOrganization } from "#lib/server/organizations.ts";
import { buildUsageMeters } from "#lib/usage-summary.ts";

export async function loadUserUsageMeters(
  db: Db,
  userId: string,
  organizationId?: string | null,
) {
  const org = await resolveUserOrganization(db, userId, organizationId);
  if (!org) {
    return buildUsageMeters({
      limits: plans.free.included,
      storageBytes: 0,
      aiSpentNanos: 0,
      compileSeconds: 0,
    });
  }

  const plan = await getOrganizationPlan(db, org.id);
  const caps = await getMeterSettings(db, org.id);
  const storageBytes = await getOrganizationStorageBytes(db, org.id);
  const [usage] = await db
    .select({
      aiNanos: sql<string>`coalesce(sum(${creditEntry.quotedNanos}) filter (where ${creditEntry.meter} = 'ai'), 0)`,
      aiPrepaidNanos: sql<string>`coalesce(-sum(${creditEntry.amountNanos}) filter (where ${creditEntry.meter} = 'ai'), 0)`,
      compileSeconds: sql<string>`coalesce(sum(${creditEntry.units}) filter (where ${creditEntry.meter} = 'compile'), 0)`,
    })
    .from(creditEntry)
    .where(
      and(
        eq(creditEntry.accountId, org.id),
        eq(creditEntry.kind, "usage"),
        eq(creditEntry.state, "settled"),
        eq(creditEntry.periodStart, startOfCurrentBillingMonth()),
      ),
    );

  const { included } = plans[plan];
  // The agent can use the plan's credit, then whatever was prepaid.
  const aiSpentNanos = Number(usage?.aiNanos ?? 0);
  const aiPrepaidNanos = Number(usage?.aiPrepaidNanos ?? 0);
  const prepaidNanos = Number(
    await getAvailablePrepaidBalanceNanos(db, org.id),
  );
  const aiNanos =
    Math.max(included.aiNanos, aiSpentNanos - aiPrepaidNanos) +
    aiPrepaidNanos +
    Math.max(0, prepaidNanos);
  return buildUsageMeters({
    limits: {
      storageBytes: caps.storageBytes ?? included.storageBytes,
      aiNanos: Math.min(caps.aiNanos ?? aiNanos, aiNanos),
      compileSeconds: caps.compileSeconds ?? included.compileSeconds,
    },
    storageBytes: Number(storageBytes),
    aiSpentNanos,
    compileSeconds: Number(usage?.compileSeconds ?? 0),
  });
}
