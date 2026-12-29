import { queryOptions } from "@tanstack/react-query";
import { createServerFn } from "@tanstack/react-start";
import { and, desc, eq, sql } from "drizzle-orm";
import * as v from "valibot";

import {
  formatPrice,
  formatUsdFromNanos,
  nanosPerUsd,
  storageNanosPerGbMonth,
} from "#lib/billing/pricing.ts";
import { RequestError } from "#lib/request-error.ts";
import {
  getMeterSettings,
  lockOrganizationWallet,
  meterSettingsSchema,
} from "#lib/server/billing/ledger.ts";
import {
  aiRun,
  aiThread,
  creditEntry,
  organization,
  project,
} from "#lib/server/db/schema.ts";
import {
  isOrganizationAdmin,
  listUserOrganizations,
} from "#lib/server/organizations.ts";
import { requireUser } from "#lib/server/projects/request.ts";

const loadUsage = createServerFn()
  .validator(v.optional(v.string()))
  .handler(async ({ context, data: requestedId }) => {
    const { db } = context;
    const organizations = await listUserOrganizations(
      db,
      requireUser(context).id,
    );
    const active = requestedId
      ? organizations.find(({ id }) => id === requestedId)
      : (organizations.find(({ isPersonal }) => isPersonal) ??
        organizations[0]);
    if (requestedId && !active)
      throw new RequestError(404, "Organization not found");

    const rows = active
      ? await db
          .select()
          .from(creditEntry)
          .where(eq(creditEntry.accountId, active.id))
          .orderBy(desc(creditEntry.createdAt))
          .limit(50)
      : [];
    const limits = active ? await getMeterSettings(db, active.id) : {};

    return {
      storageRate: formatUsdFromNanos(Number(storageNanosPerGbMonth)),
      organizationId: active?.id ?? null,
      organizations: organizations.map(({ id, name }) => ({ id, name })),
      canManage: active?.role === "owner" || active?.role === "admin",
      limits,
      entries: rows.map((entry) => ({
        id: entry.id,
        kind: entry.kind,
        meter: entry.meter,
        amountUsd: (
          Number(
            entry.meter === "ai" && entry.quotedNanos !== null
              ? -entry.quotedNanos
              : entry.amountNanos,
          ) / 1e9
        ).toFixed(4),
        createdAt: entry.createdAt.toISOString(),
      })),
    };
  });

/** What an organization used, or the personal one by default. */
export const usageQuery = (organizationId?: string) =>
  queryOptions({
    queryKey: ["usage", organizationId ?? null],
    queryFn: ({ signal }) => loadUsage({ data: organizationId, signal }),
  });

export const MAX_AI_USD = 10_000;

/** Limits what an organization can use in a month. A null limit removes it. */
export const saveUsageLimits = createServerFn({ method: "POST" })
  .validator(
    v.object({ organizationId: v.string(), limits: meterSettingsSchema }),
  )
  .handler(async ({ context, data: { organizationId, limits } }) => {
    const { db } = context;
    const { id: userId } = requireUser(context);
    if (!(await isOrganizationAdmin(db, organizationId, userId)))
      throw new RequestError(
        403,
        "Organization owner or admin access required.",
      );
    if ((limits.aiNanos ?? 0) > MAX_AI_USD * nanosPerUsd)
      throw new RequestError(
        400,
        `Enter an AI limit from $0 to ${formatPrice(MAX_AI_USD)}.`,
      );
    await db.transaction(async (tx) => {
      await lockOrganizationWallet(tx, organizationId);
      await tx
        .update(organization)
        .set({
          settings: sql`coalesce(${organization.settings}, '{}'::jsonb) || ${JSON.stringify(limits)}::jsonb`,
        })
        .where(eq(organization.id, organizationId));
    });
  });

export const runStatuses = ["completed", "failed", "running"] as const;
const runStatus = v.optional(v.picklist(runStatuses));

const loadRuns = createServerFn()
  .validator(runStatus)
  .handler(async ({ context, data: status }) => {
    const rows = await context.db
      .select({
        id: aiRun.id,
        status: aiRun.status,
        model: aiRun.model,
        request: aiRun.request,
        startedAt: aiRun.startedAt,
        finishedAt: aiRun.finishedAt,
        projectId: project.id,
        projectName: project.name,
      })
      .from(aiRun)
      .innerJoin(aiThread, eq(aiThread.id, aiRun.threadId))
      .innerJoin(project, eq(project.id, aiThread.projectId))
      .where(
        and(
          eq(aiRun.userId, requireUser(context).id),
          status && eq(aiRun.status, status),
        ),
      )
      .orderBy(desc(aiRun.startedAt))
      .limit(100);
    return rows.map(({ request, startedAt, finishedAt, ...run }) => ({
      ...run,
      prompt: request?.prompt.slice(0, 120) ?? "",
      startedAt: startedAt.toISOString(),
      durationMs: finishedAt && finishedAt.getTime() - startedAt.getTime(),
    }));
  });

export const runsQuery = (status: v.InferOutput<typeof runStatus>) =>
  queryOptions({
    queryKey: ["usage", "runs", status ?? "all"],
    queryFn: ({ signal }) => loadRuns({ data: status, signal }),
  });
