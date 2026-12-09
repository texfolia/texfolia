import type { Db } from "@texfolia/db";
import { aiRequest, aiRun, aiThread, project, user } from "@texfolia/db/schema";
import { and, asc, desc, eq, exists, gte, lt, sql } from "drizzle-orm";
import * as v from "valibot";

import { getOrganizationAiSettings } from "./metering";
import { BillingError, nanoDollars } from "./usage";
import {
  resolveUsagePeriod,
  roundDollars,
  type UsagePeriod,
  type UsageRun,
  type UsageRunFilters,
  type UsageRunRequest,
  type UsageRunsPage,
} from "./usage-analytics";
import { usageScope } from "./usage-analytics.server";

export const maxUsageRunsPage = 100;
/** The most runs one CSV export holds. */
export const maxUsageRunsExport = 100_000;

const uuid = v.pipe(v.string(), v.uuid());
// Postgres's own text form of a timestamptz, which keeps its microseconds.
const cursorSchema = v.object({
  createdAt: v.pipe(
    v.string(),
    v.regex(
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d{1,6})?[+-]\d{2}(?::\d{2})?$/,
    ),
  ),
  id: uuid,
});

function encodeCursor(cursor: v.InferOutput<typeof cursorSchema>) {
  return btoa(JSON.stringify([cursor.createdAt, cursor.id]))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/[=]+$/, "");
}

function decodeCursor(raw: string) {
  try {
    const [createdAt, id] = JSON.parse(
      atob(raw.replaceAll("-", "+").replaceAll("_", "/")),
    ) as unknown[];
    return v.parse(cursorSchema, { createdAt, id });
  } catch {
    throw new BillingError("This page of usage expired. Reload it.", 400);
  }
}

/**
 * One page of runs for the usage detail view, newest first, paged by
 * (created_at, id) so each page is a range of the payer's or user's run index.
 */
export async function getUsageRuns(
  db: Db,
  {
    userId,
    organizationId,
    period = "current_month",
    filters = {},
    cursor,
    limit = 50,
    now = new Date(),
  }: {
    userId: string;
    organizationId?: string;
    period?: UsagePeriod;
    filters?: UsageRunFilters;
    cursor?: string;
    limit?: number;
    now?: Date;
  },
): Promise<UsageRunsPage> {
  const resolved = resolveUsagePeriod(period, now);
  const { scope, selectedOrg, aiScopeCondition } = await usageScope(db, {
    userId,
    organizationId,
  });
  for (const id of [filters.projectId, filters.threadId])
    if (id !== undefined && !v.is(uuid, id))
      return {
        scope,
        payerLabel: selectedOrg?.name ?? "Personal",
        organization: selectedOrg && {
          id: selectedOrg.id,
          name: selectedOrg.name,
        },
        period: { id: resolved.id, label: resolved.label },
        runs: [],
        nextCursor: null,
      };
  const after = cursor ? decodeCursor(cursor) : null;
  const size = Math.min(Math.max(1, Math.trunc(limit)), maxUsageRunsPage);
  const requestOf = (condition: ReturnType<typeof eq>) =>
    exists(
      db
        .select({ one: sql`1` })
        .from(aiRequest)
        .where(and(eq(aiRequest.runId, aiRun.id), condition)),
    );
  // Every request's total, whatever its time: a run is one turn.
  const totals = db
    .select({
      requests: sql<number>`count(*)::int`.as("requests"),
      pendingRequests:
        sql<number>`count(*) filter (where ${aiRequest.status} in ('pending', 'priced'))::int`.as(
          "pending_requests",
        ),
      provider: sql<string | null>`max(${aiRequest.provider})`.as("provider"),
      inputTokens:
        sql<number>`coalesce(sum(${aiRequest.inputTokens}), 0)::float8`.as(
          "input_tokens",
        ),
      cachedInputTokens:
        sql<number>`coalesce(sum(${aiRequest.cachedInputTokens}), 0)::float8`.as(
          "cached_input_tokens",
        ),
      outputTokens:
        sql<number>`coalesce(sum(${aiRequest.outputTokens}), 0)::float8`.as(
          "output_tokens",
        ),
      chargedNanos: sql<string>`coalesce(sum(${aiRequest.chargedNanos}), 0)`.as(
        "charged_nanos",
      ),
      reservedNanos:
        sql<string>`coalesce(sum(case when ${aiRequest.chargedNanos} is null then ${aiRequest.reservedNanos} else 0 end), 0)`.as(
          "reserved_nanos",
        ),
    })
    .from(aiRequest)
    .where(eq(aiRequest.runId, aiRun.id))
    .as("totals");
  const rows = await db
    .select({
      id: aiRun.id,
      createdAt: aiRun.createdAt,
      createdAtText: sql<string>`${aiRun.createdAt}::text`,
      finishedAt: aiRun.finishedAt,
      status: aiRun.status,
      userId: aiRun.userId,
      memberName: user.name,
      memberEmail: user.email,
      projectId: aiRun.projectId,
      projectName: project.name,
      threadId: aiRun.threadId,
      threadTitle: aiThread.title,
      threadOwner: aiThread.userId,
      threadVisibility: aiThread.visibility,
      model: aiRun.model,
      requests: totals.requests,
      pendingRequests: totals.pendingRequests,
      provider: totals.provider,
      inputTokens: totals.inputTokens,
      cachedInputTokens: totals.cachedInputTokens,
      outputTokens: totals.outputTokens,
      chargedNanos: totals.chargedNanos,
      reservedNanos: totals.reservedNanos,
    })
    .from(aiRun)
    .innerJoinLateral(totals, sql`true`)
    .leftJoin(user, eq(user.id, aiRun.userId))
    .leftJoin(project, eq(project.id, aiRun.projectId))
    .leftJoin(aiThread, eq(aiThread.id, aiRun.threadId))
    .where(
      and(
        aiScopeCondition,
        gte(aiRun.createdAt, resolved.start),
        lt(aiRun.createdAt, resolved.end),
        filters.memberId ? eq(aiRun.userId, filters.memberId) : undefined,
        filters.projectId ? eq(aiRun.projectId, filters.projectId) : undefined,
        filters.threadId ? eq(aiRun.threadId, filters.threadId) : undefined,
        filters.model ? eq(aiRun.model, filters.model) : undefined,
        // Only priced requests know their provider.
        filters.provider
          ? requestOf(eq(aiRequest.provider, filters.provider))
          : undefined,
        after
          ? sql`(${aiRun.createdAt}, ${aiRun.id}) < (${after.createdAt}::timestamptz, ${after.id}::uuid)`
          : undefined,
      ),
    )
    .orderBy(desc(aiRun.createdAt), desc(aiRun.id))
    .limit(size + 1);
  const privateTitlesVisible = selectedOrg
    ? (await getOrganizationAiSettings(db, selectedOrg.id))
        .privateChatTitlesVisible
    : false;
  const page = rows.slice(0, size);
  const last = page.at(-1);
  const runs: UsageRun[] = page.map((row) => ({
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    durationMs: row.finishedAt
      ? Math.max(0, row.finishedAt.getTime() - row.createdAt.getTime())
      : null,
    status: row.status,
    userId: row.userId,
    memberName: row.memberName ?? "Deleted user",
    memberEmail: row.memberEmail ?? "",
    projectId: row.projectId,
    projectName: row.projectName ?? "Deleted project",
    threadId: row.threadId,
    // Members' private chat titles show only while the organization says so,
    // and members are told in the chat.
    chatTitle: !row.threadId
      ? null
      : row.threadTitle === null
        ? "Deleted chat"
        : row.threadVisibility === "shared" ||
            row.threadOwner === userId ||
            privateTitlesVisible
          ? row.threadTitle
          : "Private chat",
    model: row.model,
    provider: row.provider,
    requests: row.requests,
    pendingRequests: row.pendingRequests,
    inputTokens: row.inputTokens,
    cachedInputTokens: row.cachedInputTokens,
    outputTokens: row.outputTokens,
    chargedDollars: roundDollars(Number(row.chargedNanos) / nanoDollars),
    reservedDollars: roundDollars(Number(row.reservedNanos) / nanoDollars),
  }));
  return {
    scope,
    payerLabel: selectedOrg?.name ?? "Personal",
    organization: selectedOrg && { id: selectedOrg.id, name: selectedOrg.name },
    period: { id: resolved.id, label: resolved.label },
    runs,
    nextCursor:
      rows.length > size && last
        ? encodeCursor({ createdAt: last.createdAtText, id: last.id })
        : null,
  };
}

/** Every run matching the detail view's filters, for its CSV export. */
export async function exportUsageRuns(
  db: Db,
  options: Omit<Parameters<typeof getUsageRuns>[1], "cursor" | "limit">,
) {
  let page = await getUsageRuns(db, { ...options, limit: maxUsageRunsPage });
  const runs = [...page.runs];
  while (page.nextCursor && runs.length < maxUsageRunsExport) {
    page = await getUsageRuns(db, {
      ...options,
      cursor: page.nextCursor,
      limit: maxUsageRunsPage,
    });
    runs.push(...page.runs);
  }
  return { ...page, runs: runs.slice(0, maxUsageRunsExport) };
}

/** One run's requests, for a viewer who can see the run. */
export async function getUsageRunRequests(
  db: Db,
  {
    userId,
    organizationId,
    runId,
  }: { userId: string; organizationId?: string; runId: string },
): Promise<UsageRunRequest[]> {
  if (!v.is(uuid, runId)) throw new BillingError("Run not found.", 404);
  const { aiScopeCondition } = await usageScope(db, { userId, organizationId });
  const [run] = await db
    .select({ id: aiRun.id })
    .from(aiRun)
    .where(and(eq(aiRun.id, runId), aiScopeCondition));
  if (!run) throw new BillingError("Run not found.", 404);
  const rows = await db
    .select({
      id: aiRequest.id,
      createdAt: aiRequest.createdAt,
      model: aiRequest.model,
      provider: aiRequest.provider,
      status: aiRequest.status,
      inputTokens: aiRequest.inputTokens,
      cachedInputTokens: aiRequest.cachedInputTokens,
      cacheWriteInputTokens: aiRequest.cacheWriteInputTokens,
      outputTokens: aiRequest.outputTokens,
      chargedNanos: aiRequest.chargedNanos,
      reservedNanos: aiRequest.reservedNanos,
    })
    .from(aiRequest)
    .where(eq(aiRequest.runId, runId))
    .orderBy(asc(aiRequest.createdAt), asc(aiRequest.id))
    .limit(200);
  return rows.map(({ chargedNanos, reservedNanos, ...row }) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    chargedDollars:
      chargedNanos === null ? null : roundDollars(chargedNanos / nanoDollars),
    reservedDollars: roundDollars(reservedNanos / nanoDollars),
  }));
}
