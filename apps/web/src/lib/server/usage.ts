import { and, eq, gte, isNull, sql } from "drizzle-orm";

import {
  getOrganizationPlanTier,
  startOfCurrentBillingMonth,
} from "#lib/server/billing.ts";
import type { Db } from "#lib/server/db/index.ts";
import {
  creditEntry,
  project,
  projectNode,
  user,
} from "#lib/server/db/schema.ts";
import { resolveUserOrganization } from "#lib/server/organizations.ts";
import {
  buildUsageMeters,
  type UsageMeterSummary,
} from "#lib/usage-summary.ts";

function readAiCapNanos(raw: unknown): number | null {
  let obj: Record<string, unknown> | null = null;
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object")
        obj = parsed as Record<string, unknown>;
    } catch {
      return null;
    }
  } else if (raw && typeof raw === "object") {
    obj = raw as Record<string, unknown>;
  }
  return typeof obj?.aiCapNanos === "number" ? obj.aiCapNanos : null;
}

export async function loadOrganizationUsageMeters(
  db: Db,
  organizationId: string,
  userIdForCap?: string,
): Promise<UsageMeterSummary[]> {
  const monthStart = startOfCurrentBillingMonth();

  const [plan, userRow, [storageRow], usageRows] = await Promise.all([
    getOrganizationPlanTier(db, organizationId),
    userIdForCap
      ? db
          .select({ settings: user.settings })
          .from(user)
          .where(eq(user.id, userIdForCap))
          .limit(1)
          .then((rows) => rows[0])
      : Promise.resolve(undefined),
    db
      .select({
        totalBytes: sql<string>`coalesce(sum(${projectNode.sizeBytes}), 0)`,
      })
      .from(projectNode)
      .innerJoin(project, eq(project.id, projectNode.projectId))
      .where(
        and(
          eq(project.organizationId, organizationId),
          isNull(project.deletedAt),
          isNull(projectNode.deletedAt),
        ),
      ),
    db
      .select({
        meter: creditEntry.meter,
        amountNanos: creditEntry.amountNanos,
        quotedNanos: creditEntry.quotedNanos,
        units: creditEntry.units,
      })
      .from(creditEntry)
      .where(
        and(
          eq(creditEntry.accountId, organizationId),
          eq(creditEntry.kind, "usage"),
          eq(creditEntry.state, "settled"),
          gte(creditEntry.createdAt, monthStart),
        ),
      ),
  ]);

  let aiSpentNanos = 0;
  let compileSeconds = 0;
  for (const row of usageRows) {
    if (row.meter === "ai") {
      aiSpentNanos += Math.abs(Number(row.quotedNanos ?? row.amountNanos));
    } else if (row.meter === "compile") {
      compileSeconds += Math.max(0, Number(row.units ?? 0));
    }
  }

  return buildUsageMeters({
    plan,
    storageBytes: Number(storageRow?.totalBytes ?? 0),
    aiSpentNanos,
    aiCapNanos: readAiCapNanos(userRow?.settings),
    compileSeconds,
  });
}

export async function loadUserUsageMeters(
  db: Db,
  userId: string,
  organizationId?: string | null,
): Promise<UsageMeterSummary[]> {
  const org = await resolveUserOrganization(db, userId, organizationId);
  if (!org) {
    return buildUsageMeters({
      plan: "free",
      storageBytes: 0,
      aiSpentNanos: 0,
      compileSeconds: 0,
    });
  }
  return loadOrganizationUsageMeters(db, org.id, userId);
}
