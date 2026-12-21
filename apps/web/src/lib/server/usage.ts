import { and, desc, eq, gte, isNull, sql } from "drizzle-orm";

import type { Db } from "#lib/server/db/index.ts";
import {
  creditEntry,
  project,
  projectNode,
  subscription,
  user,
} from "#lib/server/db/schema.ts";
import {
  buildUsageMeters,
  type PlanTier,
  type UsageMeterSummary,
} from "#lib/usage-summary.ts";

function startOfCurrentMonth(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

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

export async function loadUserUsageMeters(
  db: Db,
  userId: string,
): Promise<UsageMeterSummary[]> {
  const monthStart = startOfCurrentMonth();

  const [subs, [userRow], [storageRow], usageRows] = await Promise.all([
    db
      .select({ plan: subscription.plan, status: subscription.status })
      .from(subscription)
      .where(eq(subscription.referenceId, userId))
      .orderBy(desc(subscription.periodEnd))
      .limit(5),
    db
      .select({ settings: user.settings })
      .from(user)
      .where(eq(user.id, userId))
      .limit(1),
    db
      .select({
        totalBytes: sql<string>`coalesce(sum(${projectNode.sizeBytes}), 0)`,
      })
      .from(projectNode)
      .innerJoin(project, eq(project.id, projectNode.projectId))
      .where(
        and(
          eq(project.ownerId, userId),
          isNull(project.deletedAt),
          isNull(projectNode.deletedAt),
        ),
      ),
    db
      .select({
        meter: creditEntry.meter,
        amountNanos: creditEntry.amountNanos,
        units: creditEntry.units,
      })
      .from(creditEntry)
      .where(
        and(
          eq(creditEntry.accountId, userId),
          eq(creditEntry.kind, "usage"),
          gte(creditEntry.createdAt, monthStart),
        ),
      ),
  ]);

  const activeSub = subs.find(
    (s) => s.status === "active" || s.status === "trialing",
  );
  const plan: PlanTier =
    activeSub?.plan === "team"
      ? "team"
      : activeSub?.plan === "pro"
        ? "pro"
        : "free";

  let aiSpentNanos = 0;
  let compileSeconds = 0;
  for (const row of usageRows) {
    if (row.meter === "ai") {
      aiSpentNanos += Math.abs(Number(row.amountNanos));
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
