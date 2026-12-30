import { and, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";

import { plans } from "#lib/billing/pricing.ts";
import {
  getAvailablePrepaidBalanceNanos,
  getMeterSettings,
  getOrganizationPlan,
  getOrganizationStorageBytes,
  startOfCurrentBillingMonth,
} from "#lib/server/billing/ledger.ts";
import type { Db } from "#lib/server/db/index.ts";
import {
  aiRun,
  aiThread,
  creditEntry,
  project,
  projectNode,
  user,
} from "#lib/server/db/schema.ts";
import { resolveUserOrganization } from "#lib/server/organizations.ts";
import { type ProjectRole, rolesOf } from "#lib/server/projects/access.ts";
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

/** What a person asks to see: a month of an organization that they belong to. */
export type UsageScope = {
  organizationId: string;
  viewerId: string;
  /** Owners and admins see who used what. */
  canManage: boolean;
  month: Date;
};

type LoggedMeter = "ai" | "compile";

const inMonth = ({ organizationId, month }: UsageScope) =>
  and(
    eq(creditEntry.accountId, organizationId),
    eq(creditEntry.kind, "usage"),
    eq(creditEntry.state, "settled"),
    eq(creditEntry.periodStart, month),
    inArray(creditEntry.meter, ["ai", "compile"]),
  );

/** Names a project only to the people who can open it. */
function projectLabel(
  project: { id: string; name: string; deletedAt: Date | null } | null,
  role: ProjectRole | null,
) {
  if (!project) return { id: null, name: "Deleted project" };
  if (!role) return { id: null, name: "Private project" };
  return { id: project.deletedAt ? null : project.id, name: project.name };
}

const modelLabel = (model: string | null) =>
  model?.split("/").at(-1) ?? "Unknown model";

/** The months an organization used anything in, newest first. */
export async function listUsageMonths(db: Db, organizationId: string) {
  const rows = await db
    .selectDistinct({ month: creditEntry.periodStart })
    .from(creditEntry)
    .where(
      and(
        eq(creditEntry.accountId, organizationId),
        inArray(creditEntry.meter, ["ai", "compile"]),
        isNotNull(creditEntry.periodStart),
      ),
    )
    .orderBy(desc(creditEntry.periodStart));
  const current = startOfCurrentBillingMonth().getTime();
  const months = rows.map(({ month }) => month!.getTime());
  return [...new Set([current, ...months])].map((time) => new Date(time));
}

export type UsageShare = { id: string | null; name: string; amount: number };

function addShare(shares: UsageShare[], id: string | null, name: string) {
  let share = shares.find((share) => share.id === id && share.name === name);
  if (!share) shares.push((share = { id, name, amount: 0 }));
  return share;
}

const byAmount = (a: UsageShare, b: UsageShare) => b.amount - a.amount;

/** A month of one meter: AI in nanos of a dollar, compile time in seconds. */
export async function loadMonthlyUsage(db: Db, scope: UsageScope) {
  const access = rolesOf(db, scope.viewerId);
  const day = sql<number>`extract(day from ${creditEntry.createdAt} at time zone 'UTC')::int`;
  const rows = await db
    .select({
      meter: creditEntry.meter,
      day,
      project: {
        id: project.id,
        name: project.name,
        deletedAt: project.deletedAt,
      },
      role: access.role,
      userId: creditEntry.userId,
      userName: sql<
        string | null
      >`coalesce(nullif(${user.name}, ''), ${user.email})`,
      model: aiRun.model,
      count: sql<number>`count(*)::int`,
      costNanos: sql<string>`coalesce(sum(${creditEntry.quotedNanos}), 0)`,
      seconds: sql<string>`coalesce(sum(${creditEntry.units}), 0)`,
      prepaidNanos: sql<string>`coalesce(-sum(${creditEntry.amountNanos}), 0)`,
    })
    .from(creditEntry)
    .leftJoin(project, eq(project.id, creditEntry.projectId))
    .leftJoin(access, eq(access.projectId, creditEntry.projectId))
    .leftJoin(user, eq(user.id, creditEntry.userId))
    .leftJoin(aiRun, eq(aiRun.id, creditEntry.runId))
    .where(inMonth(scope))
    .groupBy(
      creditEntry.meter,
      day,
      project.id,
      access.role,
      creditEntry.userId,
      user.id,
      aiRun.model,
    );

  const { month } = scope;
  const daysInMonth = new Date(
    Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0),
  ).getUTCDate();

  const monthOf = (meter: LoggedMeter) => {
    const total = {
      count: 0,
      amount: 0,
      prepaidNanos: 0,
      days: Array.from({ length: daysInMonth }, () => 0),
      projects: [] as UsageShare[],
      models: [] as UsageShare[],
      people: [] as UsageShare[],
    };
    for (const row of rows) {
      if (row.meter !== meter) continue;
      const amount = Number(meter === "ai" ? row.costNanos : row.seconds);
      total.count += row.count;
      total.amount += amount;
      total.prepaidNanos += Number(row.prepaidNanos);
      total.days[row.day - 1]! += amount;
      const { id, name } = projectLabel(row.project, row.role);
      addShare(total.projects, id, name).amount += amount;
      if (meter === "ai") {
        const model = modelLabel(row.model);
        addShare(total.models, row.model, model).amount += amount;
      }
      if (scope.canManage)
        addShare(
          total.people,
          row.userId,
          row.userName ?? "Deleted account",
        ).amount += amount;
    }
    total.projects.sort(byAmount);
    total.models.sort(byAmount);
    total.people.sort(byAmount);
    return total;
  };
  return { ai: monthOf("ai"), compile: monthOf("compile") };
}

export type MonthlyUsage = Awaited<ReturnType<typeof loadMonthlyUsage>>["ai"];

/** The agent replies and compiles of a month, newest first. */
export async function listUsageEntries(
  db: Db,
  scope: UsageScope,
  { meter, limit }: { meter?: LoggedMeter; limit: number },
) {
  const access = rolesOf(db, scope.viewerId);
  const rows = await db
    .select({
      entry: creditEntry,
      project: {
        id: project.id,
        name: project.name,
        deletedAt: project.deletedAt,
      },
      role: access.role,
      userName: sql<
        string | null
      >`coalesce(nullif(${user.name}, ''), ${user.email})`,
      model: aiRun.model,
      runStatus: aiRun.status,
      chatTitle: aiThread.title,
      chatOwnerId: aiThread.userId,
      chatVisibility: aiThread.visibility,
    })
    .from(creditEntry)
    .leftJoin(project, eq(project.id, creditEntry.projectId))
    .leftJoin(access, eq(access.projectId, creditEntry.projectId))
    .leftJoin(user, eq(user.id, creditEntry.userId))
    .leftJoin(aiRun, eq(aiRun.id, creditEntry.runId))
    .leftJoin(aiThread, eq(aiThread.id, aiRun.threadId))
    .where(and(inMonth(scope), meter && eq(creditEntry.meter, meter)))
    .orderBy(desc(creditEntry.createdAt), desc(creditEntry.id))
    .limit(limit);

  return rows.map(({ entry, ...row }) => {
    const readable =
      row.role &&
      (row.chatOwnerId === scope.viewerId || row.chatVisibility === "shared");
    const isAi = entry.meter === "ai";
    return {
      id: entry.id,
      meter: isAi ? ("ai" as const) : ("compile" as const),
      createdAt: entry.createdAt.toISOString(),
      project: projectLabel(row.project, row.role),
      person: scope.canManage ? (row.userName ?? "Deleted account") : null,
      chat: !isAi
        ? null
        : !row.chatTitle
          ? "Deleted chat"
          : readable
            ? row.chatTitle
            : "Private chat",
      model: isAi ? modelLabel(row.model) : null,
      failed: isAi
        ? row.runStatus === "failed"
        : !["succeeded", "cancelled"].includes(String(entry.details?.outcome)),
      units: Number(entry.units ?? 0),
      costNanos: Number(entry.quotedNanos ?? 0),
      prepaidNanos: Number(-entry.amountNanos),
    };
  });
}

export type UsageEntry = Awaited<ReturnType<typeof listUsageEntries>>[number];

/** What each project stores now, and the credit that storage uses this month. */
export async function loadStorageUsage(
  db: Db,
  { organizationId, viewerId }: UsageScope,
) {
  const access = rolesOf(db, viewerId);
  const bytes = sql<string>`coalesce(sum(${projectNode.sizeBytes}), 0)`;
  const rows = await db
    .select({
      id: project.id,
      name: project.name,
      role: access.role,
      deletedAt: project.deletedAt,
      bytes,
    })
    .from(project)
    .innerJoin(
      projectNode,
      and(eq(projectNode.projectId, project.id), isNull(projectNode.deletedAt)),
    )
    .leftJoin(access, eq(access.projectId, project.id))
    .where(
      and(
        eq(project.organizationId, organizationId),
        isNull(project.deletedAt),
      ),
    )
    .groupBy(project.id, access.role);
  const [hold] = await db
    .select({ amountNanos: creditEntry.amountNanos })
    .from(creditEntry)
    .where(
      and(
        eq(creditEntry.accountId, organizationId),
        eq(creditEntry.meter, "storage"),
        eq(creditEntry.periodStart, startOfCurrentBillingMonth()),
      ),
    );

  const projects: UsageShare[] = [];
  for (const { bytes, ...row } of rows) {
    const { id, name } = projectLabel(row, row.role);
    addShare(projects, id, name).amount += Number(bytes);
  }
  return {
    projects: projects.sort(byAmount),
    prepaidNanos: hold ? Number(-hold.amountNanos) : 0,
  };
}
