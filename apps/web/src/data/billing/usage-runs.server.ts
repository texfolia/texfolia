import { and, asc, desc, eq, getColumns, gte, lt, sql } from "drizzle-orm";
import * as v from "valibot";

import type { Db } from "~/db";
import { aiThread, aiTurn, creditEntry, project, user } from "~/db/schema";
import { BillingError, nanoDollars } from "~/lib/billing/usage";
import {
  resolveUsagePeriod,
  roundDollars,
  type UsagePeriod,
  type UsageRun,
  type UsageRunFilters,
  type UsageRunRequest,
  type UsageRunsPage,
} from "~/lib/billing/usage-analytics";

import { getOrganizationAiSettings } from "./metering";
import { aiModel, aiProvider, usageScope } from "./usage-analytics.server";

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
  // A run is one turn, or one one-shot run: its requests' ledger entries.
  const runGroups = db.$with("runs").as(
    db
      .select({
        id: sql<string>`${creditEntry.turnId}`.as("id"),
        createdAt: sql<Date>`min(${creditEntry.createdAt})`
          .mapWith(creditEntry.createdAt)
          .as("created_at"),
        userId: sql<string | null>`max(${creditEntry.userId})`.as("user_id"),
        projectId: sql<string | null>`max(${creditEntry.projectId}::text)`.as(
          "project_id",
        ),
        model: sql<string | null>`max(${aiModel})`.as("model"),
        provider: sql<string | null>`max(${aiProvider})`.as("provider"),
        requests: sql<number>`count(*)::int`.as("requests"),
        pendingRequests:
          sql<number>`count(*) filter (where ${creditEntry.state} = 'pending')::int`.as(
            "pending_requests",
          ),
        inputTokens:
          sql<number>`coalesce(sum((${creditEntry.details} ->> 'inputTokens')::bigint), 0)::float8`.as(
            "input_tokens",
          ),
        cachedInputTokens:
          sql<number>`coalesce(sum((${creditEntry.details} ->> 'cachedInputTokens')::bigint), 0)::float8`.as(
            "cached_input_tokens",
          ),
        outputTokens:
          sql<number>`coalesce(sum((${creditEntry.details} ->> 'outputTokens')::bigint), 0)::float8`.as(
            "output_tokens",
          ),
        chargedNanos:
          sql<string>`coalesce(sum(-${creditEntry.amountNanos}) filter (where ${creditEntry.state} = 'settled'), 0)`.as(
            "charged_nanos",
          ),
        reservedNanos:
          sql<string>`coalesce(sum(-${creditEntry.amountNanos}) filter (where ${creditEntry.state} in ('pending', 'review')), 0)`.as(
            "reserved_nanos",
          ),
      })
      .from(creditEntry)
      .where(
        and(
          aiScopeCondition,
          sql`${creditEntry.turnId} is not null`,
          gte(creditEntry.createdAt, resolved.start),
          lt(creditEntry.createdAt, resolved.end),
          filters.memberId
            ? eq(creditEntry.userId, filters.memberId)
            : undefined,
          filters.projectId
            ? eq(creditEntry.projectId, filters.projectId)
            : undefined,
        ),
      )
      .groupBy(creditEntry.turnId),
  );
  const rows = await db
    .with(runGroups)
    .select({
      ...getColumns(runGroups),
      // The turn's model; a one-shot run's is its requests'.
      model: sql<string | null>`coalesce(${aiTurn.model}, ${runGroups.model})`,
      createdAtText: sql<string>`${runGroups.createdAt}::text`,
      finishedAt: aiTurn.finishedAt,
      status: aiTurn.status,
      memberName: user.name,
      memberEmail: user.email,
      projectName: project.name,
      threadId: aiTurn.threadId,
      threadTitle: aiThread.title,
      threadOwner: aiThread.userId,
      threadVisibility: aiThread.visibility,
    })
    .from(runGroups)
    .leftJoin(aiTurn, sql`${aiTurn.id} = ${runGroups.id}::uuid`)
    .leftJoin(aiThread, eq(aiThread.id, aiTurn.threadId))
    .leftJoin(user, eq(user.id, runGroups.userId))
    .leftJoin(project, sql`${project.id}::text = ${runGroups.projectId}`)
    .where(
      and(
        filters.threadId ? eq(aiTurn.threadId, filters.threadId) : undefined,
        filters.model
          ? sql`coalesce(${aiTurn.model}, ${runGroups.model}) = ${filters.model}`
          : undefined,
        filters.provider ? eq(runGroups.provider, filters.provider) : undefined,
        after
          ? sql`(${runGroups.createdAt}, ${runGroups.id}::uuid) < (${after.createdAt}::timestamptz, ${after.id}::uuid)`
          : undefined,
      ),
    )
    .orderBy(desc(runGroups.createdAt), desc(runGroups.id))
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
    // A one-shot run keeps no turn; its requests ran to completion.
    status: row.status ?? "succeeded",
    userId: row.userId ?? "",
    memberName: row.memberName ?? "Deleted user",
    memberEmail: row.memberEmail ?? "",
    projectId: row.projectId ?? "",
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
    model: row.model ?? "",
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
  const rows = await db
    .select({
      id: creditEntry.id,
      createdAt: creditEntry.createdAt,
      model: aiModel,
      provider: aiProvider,
      state: creditEntry.state,
      amountNanos: creditEntry.amountNanos,
      details: creditEntry.details,
    })
    .from(creditEntry)
    .where(and(eq(creditEntry.turnId, runId), aiScopeCondition))
    .orderBy(asc(creditEntry.createdAt), asc(creditEntry.id))
    .limit(200);
  if (!rows.length) throw new BillingError("Run not found.", 404);
  const status = {
    pending: "pending",
    settled: "reported",
    review: "needs_review",
    failed: "needs_review",
  } as const;
  const tokens = (details: Record<string, unknown> | null, key: string) =>
    typeof details?.[key] === "number" ? details[key] : null;
  return rows.map((row) => {
    const nanos = Number(-row.amountNanos);
    return {
      id: row.id,
      createdAt: row.createdAt.toISOString(),
      model: row.model ?? "",
      provider: row.provider,
      status: status[row.state],
      inputTokens: tokens(row.details, "inputTokens"),
      cachedInputTokens: tokens(row.details, "cachedInputTokens"),
      cacheWriteInputTokens: tokens(row.details, "cacheWriteInputTokens"),
      outputTokens: tokens(row.details, "outputTokens"),
      chargedDollars:
        row.state === "settled" ? roundDollars(nanos / nanoDollars) : null,
      reservedDollars:
        row.state === "settled" ? 0 : roundDollars(nanos / nanoDollars),
    };
  });
}
