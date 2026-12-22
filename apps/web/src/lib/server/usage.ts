import { and, eq, sql } from "drizzle-orm";

import {
  getMeterSettings,
  getOrganizationPlanTier,
  getOrganizationStorageBytes,
  startOfCurrentBillingMonth,
} from "#lib/server/billing/ledger.ts";
import { freeLimits, includedLimits } from "#lib/server/billing/pricing.ts";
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
      limits: freeLimits,
      storageBytes: 0,
      aiSpentNanos: 0,
      compileSeconds: 0,
    });
  }

  const [plan, caps, storageBytes, [usage]] = await Promise.all([
    getOrganizationPlanTier(db, org.id),
    getMeterSettings(db, org.id),
    getOrganizationStorageBytes(db, org.id),
    db
      .select({
        aiNanos: sql<string>`coalesce(sum(${creditEntry.quotedNanos}) filter (where ${creditEntry.meter} = 'ai'), 0)`,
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
      ),
  ]);

  const included = includedLimits(plan);
  return buildUsageMeters({
    limits: {
      storageBytes: caps.storageBytes ?? included.storageBytes,
      aiNanos: caps.aiNanos ?? included.aiNanos,
      compileSeconds: caps.compileSeconds ?? included.compileSeconds,
    },
    storageBytes: Number(storageBytes),
    aiSpentNanos: Number(usage?.aiNanos ?? 0),
    compileSeconds: Number(usage?.compileSeconds ?? 0),
  });
}
