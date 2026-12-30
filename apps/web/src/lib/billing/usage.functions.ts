import { queryOptions } from "@tanstack/react-query";
import { createServerFn } from "@tanstack/react-start";
import { eq, sql } from "drizzle-orm";
import * as v from "valibot";

import { formatPrice, nanosPerUsd } from "#lib/billing/pricing.ts";
import { RequestError } from "#lib/request-error.ts";
import {
  getMeterSettings,
  lockOrganizationWallet,
  meterSettingsSchema,
  startOfCurrentBillingMonth,
} from "#lib/server/billing/ledger.ts";
import { organization } from "#lib/server/db/schema.ts";
import {
  isOrganizationAdmin,
  listUserOrganizations,
} from "#lib/server/organizations.ts";
import { requireUser } from "#lib/server/projects/request.ts";
import {
  listUsageEntries,
  listUsageMonths,
  loadMonthlyUsage,
  loadStorageUsage,
  loadUserUsageMeters,
} from "#lib/server/usage.ts";
import { monthKey, monthOfKey, monthPattern } from "#lib/usage-month.ts";

const usageSearch = v.object({
  organizationId: v.optional(v.string()),
  month: v.optional(v.pipe(v.string(), v.regex(monthPattern))),
});
type UsageSearch = v.InferOutput<typeof usageSearch>;

const loadUsage = createServerFn()
  .validator(usageSearch)
  .handler(async ({ context, data }) => {
    const { db } = context;
    const { id: viewerId } = requireUser(context);
    const organizations = await listUserOrganizations(db, viewerId);
    const active = data.organizationId
      ? organizations.find(({ id }) => id === data.organizationId)
      : (organizations.find(({ isPersonal }) => isPersonal) ??
        organizations[0]);
    if (!active) throw new RequestError(404, "Organization not found");

    const scope = {
      organizationId: active.id,
      viewerId,
      canManage: active.role === "owner" || active.role === "admin",
      month: data.month ? monthOfKey(data.month) : startOfCurrentBillingMonth(),
    };
    const { ai, compile } = await loadMonthlyUsage(db, scope);
    return {
      organizationId: active.id,
      organizations: organizations.map(({ id, name }) => ({ id, name })),
      canManage: scope.canManage,
      limits: await getMeterSettings(db, active.id),
      meters: await loadUserUsageMeters(db, viewerId, active.id),
      month: monthKey(scope.month),
      currentMonth: monthKey(startOfCurrentBillingMonth()),
      months: (await listUsageMonths(db, active.id)).map(monthKey),
      ai: {
        ...ai,
        recent: await listUsageEntries(db, scope, { meter: "ai", limit: 10 }),
      },
      compile: {
        ...compile,
        recent: await listUsageEntries(db, scope, {
          meter: "compile",
          limit: 10,
        }),
      },
      storage: await loadStorageUsage(db, scope),
    };
  });

export type Usage = Awaited<ReturnType<typeof loadUsage>>;

/** What an organization used in a month: by default the personal one, now. */
export const usageQuery = ({ organizationId, month }: UsageSearch) =>
  queryOptions({
    queryKey: ["usage", organizationId ?? null, month ?? null],
    queryFn: ({ signal }) =>
      loadUsage({ data: { organizationId, month }, signal }),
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
