import {
  and,
  asc,
  desc,
  eq,
  getColumns,
  gte,
  inArray,
  isNull,
  lt,
  sql,
} from "drizzle-orm";
import type Stripe from "stripe";

import { accessibleProjects } from "~/data/projects/projects.server";
import type { Db } from "~/db";
import {
  creditEntry,
  member,
  project,
  projectJob,
  projectNode,
  user,
} from "~/db/schema";
import type { AiModel } from "~/lib/ai/schema";
import { isOrgAdmin } from "~/lib/auth/organization-roles";
import { plans } from "~/lib/billing/plans";
import { getStripeClient } from "~/lib/billing/stripe";
import { BillingError, nanoDollars } from "~/lib/billing/usage";
import {
  buildDailyAiSeries,
  buildDailyCompileSeries,
  buildSeatHistorySeries,
  computeCapUtilizationPercent,
  cacheSavingsNanos,
  type EstimatedInvoice,
  type InvoiceRecord,
  promptCacheMetrics,
  resolveUsagePeriod,
  roundDollars,
  roundMinutes,
  type SeatChangeEvent,
  type UsageDashboard,
  type UsagePeriod,
  utcDayKey,
} from "~/lib/billing/usage-analytics";
import { env as serverEnv } from "~/server-env";

import { organizationAiControls } from "./ai-controls";
import { getAiSettings, getOrganizationAiSettings } from "./metering";

type AiSlice =
  | "total"
  | "day"
  | "model"
  | "provider"
  | "model_provider"
  | "project"
  | "member";

export type UsageStripeClient = Pick<Stripe, "invoices">;

// AI usage lives on the ledger; these read one request's figures from it.
// Keys are inlined, not bound, so GROUPING sees one expression for each.
const aiDetail = (key: "model" | "provider" | AiTokenKey) =>
  sql`(${creditEntry.details} ->> ${sql.raw(`'${key}'`)})`;
type AiTokenKey =
  | "inputTokens"
  | "outputTokens"
  | "cachedInputTokens"
  | "cacheWriteInputTokens";
const aiTokens = (key: AiTokenKey) => sql`${aiDetail(key)}::bigint`;
/** The catalog model the request asked for, which the catalog prices. */
export const aiModel = sql<string | null>`${aiDetail("model")}`;
export const aiProvider = sql<string | null>`${aiDetail("provider")}`;
export const aiUsage = and(
  eq(creditEntry.kind, "usage"),
  eq(creditEntry.meter, "ai"),
);

function extractInvoiceTaxCents(invoice: Stripe.Invoice): number {
  const totalTaxes = (
    invoice as Stripe.Invoice & {
      total_taxes?: { amount: number }[] | null;
      tax?: number | null;
    }
  ).total_taxes;
  if (Array.isArray(totalTaxes) && totalTaxes.length > 0) {
    return totalTaxes.reduce((sum, item) => sum + (item.amount ?? 0), 0);
  }
  const legacyTax = (invoice as Stripe.Invoice & { tax?: number | null }).tax;
  if (typeof legacyTax === "number") return legacyTax;
  return Math.max(0, (invoice.total ?? 0) - (invoice.subtotal ?? 0));
}

export async function fetchStripeInvoices(
  stripeClient: Pick<Stripe, "invoices"> | null,
  customerId: string | null,
): Promise<{
  status: "ok" | "unavailable";
  items: InvoiceRecord[];
  note?: string;
}> {
  if (!customerId) {
    return {
      status: "unavailable",
      items: [],
      note: "No Stripe billing customer is linked to this account yet.",
    };
  }
  if (!stripeClient) {
    return {
      status: "unavailable",
      items: [],
      note: "Stripe invoice history is unavailable in this environment.",
    };
  }
  try {
    const response = await stripeClient.invoices.list({
      customer: customerId,
      limit: 12,
    });
    const items: InvoiceRecord[] = response.data.map((inv) => {
      const taxCents = extractInvoiceTaxCents(inv);
      return {
        id: inv.id,
        number: inv.number ?? null,
        createdAt: new Date(inv.created * 1000).toISOString(),
        status: inv.status ?? null,
        subtotalDollars: roundDollars((inv.subtotal ?? 0) / 100),
        taxDollars: roundDollars(taxCents / 100),
        totalDollars: roundDollars((inv.total ?? 0) / 100),
        currency: (inv.currency ?? "usd").toUpperCase(),
        hostedInvoiceUrl: inv.hosted_invoice_url ?? null,
        invoicePdf: inv.invoice_pdf ?? null,
      };
    });
    return { status: "ok", items };
  } catch {
    return {
      status: "unavailable",
      items: [],
      note: "Could not load invoices from Stripe right now. Open the Stripe Customer Portal from Billing to view invoices.",
    };
  }
}

const unavailableEstimatedInvoice = (
  hasStripeCustomer: boolean,
): EstimatedInvoice => ({
  status: "unavailable",
  subtotalDollars: null,
  taxDollars: null,
  totalDollars: null,
  currency: "USD",
  periodStart: null,
  periodEnd: null,
  lines: [],
  note: hasStripeCustomer
    ? "Current-period estimated invoice preview (including tax) is managed via Billing and the Stripe Customer Portal."
    : "Upgrade to Pro or Team in Billing to see estimated and historical invoices.",
});

/**
 * Whose usage a viewer sees: their own, or an organization's they own or
 * administer. Throws for any other organization.
 */
export async function usageScope(
  db: Db,
  { userId, organizationId }: { userId: string; organizationId?: string },
) {
  const memberships = await db.query.member.findMany({
    where: { userId },
    with: {
      organization: {
        columns: { id: true, name: true, stripeCustomerId: true },
      },
    },
  });

  const adminOrganizations = memberships.flatMap((m) =>
    m.organization && isOrgAdmin(m.role)
      ? [{ id: m.organization.id, name: m.organization.name }]
      : [],
  );

  let selectedOrg: {
    id: string;
    name: string;
    stripeCustomerId: string | null;
  } | null = null;

  if (organizationId) {
    const membership = memberships.find(
      (m) => m.organizationId === organizationId,
    );
    if (!membership || !membership.organization) {
      throw new BillingError("Organization not found", 404);
    }
    if (!isOrgAdmin(membership.role)) {
      throw new BillingError(
        "Only an organization owner or admin can view organization usage and billing.",
        403,
      );
    }
    selectedOrg = membership.organization;
  }

  const scope = selectedOrg ? ("organization" as const) : ("personal" as const);
  const referenceId = selectedOrg ? selectedOrg.id : userId;

  const [subscriptions, userRow] = await Promise.all([
    db.query.subscription.findMany({
      where: {
        referenceId,
        stripeSubscriptionId: { isNotNull: true },
        status: {
          in: [
            "active",
            "trialing",
            "past_due",
            "unpaid",
            "incomplete",
            "paused",
          ],
        },
      },
      orderBy: { periodEnd: "desc" },
    }),
    selectedOrg
      ? Promise.resolve(null)
      : db.query.user.findFirst({
          columns: { id: true, stripeCustomerId: true },
          where: { id: userId },
        }),
  ]);

  const activeSubscription = subscriptions[0] ?? null;
  const customerIds = [
    ...new Set([
      ...(selectedOrg?.stripeCustomerId ? [selectedOrg.stripeCustomerId] : []),
      ...(userRow?.stripeCustomerId ? [userRow.stripeCustomerId] : []),
      ...subscriptions.flatMap((s) => s.stripeCustomerId ?? []),
    ]),
  ];
  const primaryCustomerId = customerIds[0] ?? null;

  // Scope filter for AI queries:
  // - personal: every request this user made, whoever paid
  // - organization: every request billed to the organization
  const aiScopeCondition = and(
    aiUsage,
    selectedOrg
      ? eq(creditEntry.accountId, referenceId)
      : eq(creditEntry.userId, userId),
  );
  return {
    scope,
    selectedOrg,
    adminOrganizations,
    subscriptions,
    activeSubscription,
    customerIds,
    primaryCustomerId,
    aiScopeCondition,
  };
}

export async function getUsageDashboard(
  db: Db,
  {
    userId,
    organizationId,
    period = "current_month",
    provider,
    now = new Date(),
    stripe,
    estimatedInvoice,
    models,
  }: {
    userId: string;
    organizationId?: string;
    period?: UsagePeriod;
    /** Limits AI usage to one provider, as the Gateway names it. */
    provider?: string;
    now?: Date;
    stripe?: UsageStripeClient | null;
    /** Optional current-period preview supplied by NAT-489 once implemented. */
    estimatedInvoice?: EstimatedInvoice | null;
    /** The models on offer: their cache prices and the model controls. */
    models?: () => Promise<AiModel[]>;
  },
): Promise<UsageDashboard> {
  const resolved = resolveUsagePeriod(period, now);
  const {
    scope,
    selectedOrg,
    adminOrganizations,
    activeSubscription,
    primaryCustomerId,
    aiScopeCondition: payerCondition,
  } = await usageScope(db, { userId, organizationId });
  const aiScopeCondition = and(
    payerCondition,
    provider ? sql`${aiProvider} = ${provider}` : undefined,
  );
  const aiDateCondition = and(
    gte(creditEntry.createdAt, resolved.start),
    lt(creditEntry.createdAt, resolved.end),
  );

  // Accessible projects for compiles & storage
  const projectsList = selectedOrg
    ? await db
        .select({ id: project.id, name: project.name })
        .from(project)
        .where(
          and(
            eq(project.organizationId, selectedOrg.id),
            isNull(project.deletedAt),
          ),
        )
    : await db.query.project.findMany({
        columns: { id: true, name: true },
        where: accessibleProjects(userId),
      });

  const projectIds = projectsList.map((p) => p.id);
  const projectNameById = new Map(projectsList.map((p) => [p.id, p.name]));

  const stripeClient: UsageStripeClient | null =
    stripe !== undefined
      ? stripe
      : serverEnv.STRIPE_SECRET_KEY
        ? await getStripeClient(serverEnv.STRIPE_SECRET_KEY)
        : null;

  const aiMetricColumns = {
    chargedNanos: sql<string>`coalesce(sum(-${creditEntry.amountNanos}) filter (where ${creditEntry.state} = 'settled'), 0)`,
    reservedNanos: sql<string>`coalesce(sum(-${creditEntry.amountNanos}) filter (where ${creditEntry.state} in ('pending', 'review')), 0)`,
    // float8, not int: an organization's monthly token sums can pass 2^31.
    inputTokens: sql<number>`coalesce(sum(${aiTokens("inputTokens")}), 0)::float8`,
    outputTokens: sql<number>`coalesce(sum(${aiTokens("outputTokens")}), 0)::float8`,
    cachedInputTokens: sql<number>`coalesce(sum(${aiTokens("cachedInputTokens")}), 0)::float8`,
    cacheWriteInputTokens: sql<number>`coalesce(sum(${aiTokens("cacheWriteInputTokens")}), 0)::float8`,
    // Input of the requests that reported cache counts: the hit rate's denominator.
    cacheReportedInputTokens: sql<number>`coalesce(sum(${aiTokens("inputTokens")}) filter (where ${creditEntry.details} ? 'cachedInputTokens'), 0)::float8`,
    requests: sql<number>`count(*)::int`,
  };
  const compileMetricColumns = {
    total: sql<number>`count(*)::int`,
    succeeded: sql<number>`count(*) filter (where ${projectJob.status} = 'succeeded')::int`,
    failed: sql<number>`count(*) filter (where ${projectJob.status} = 'failed')::int`,
    durationMs: sql<string>`coalesce(sum(coalesce(${projectJob.durationMs}::double precision, (${projectJob.timeline}->'compiler'->>'compileMs')::double precision, greatest(0, extract(epoch from (${projectJob.finishedAt} - ${projectJob.startedAt})) * 1000), 0)), 0)`,
  };
  const compilePeriodWhere = and(
    inArray(projectJob.projectId, projectIds),
    gte(projectJob.createdAt, resolved.start),
    lt(projectJob.createdAt, resolved.end),
  );
  const aiDayExpr = sql<string>`to_char(${creditEntry.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`;
  const compileDayExpr = sql<string>`to_char(${projectJob.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`;

  // One scan each of the period's AI requests and compiles: GROUPING SETS
  // aggregates every breakdown in one pass, and `slice` names each row's set.
  // Names are joined to the aggregated rows, not to every request.
  const aiAggregate = db.$with("ai_usage").as(
    db
      .select({
        slice: sql<AiSlice>`case
          when grouping(${aiDayExpr}) = 0 then 'day'
          when grouping(${aiModel}) = 0 and grouping(${aiProvider}) = 0 then 'model_provider'
          when grouping(${aiModel}) = 0 then 'model'
          when grouping(${aiProvider}) = 0 then 'provider'
          when grouping(${creditEntry.projectId}) = 0 then 'project'
          when grouping(${creditEntry.userId}) = 0 then 'member'
          else 'total'
        end`.as("slice"),
        day: aiDayExpr.as("day"),
        model: aiModel.as("model"),
        provider: aiProvider.as("provider"),
        projectId: creditEntry.projectId,
        userId: creditEntry.userId,
        chargedNanos: aiMetricColumns.chargedNanos.as("charged_nanos"),
        reservedNanos: aiMetricColumns.reservedNanos.as("reserved_nanos"),
        inputTokens: aiMetricColumns.inputTokens.as("input_tokens"),
        outputTokens: aiMetricColumns.outputTokens.as("output_tokens"),
        cachedInputTokens: aiMetricColumns.cachedInputTokens.as(
          "cached_input_tokens",
        ),
        cacheWriteInputTokens: aiMetricColumns.cacheWriteInputTokens.as(
          "cache_write_input_tokens",
        ),
        cacheReportedInputTokens: aiMetricColumns.cacheReportedInputTokens.as(
          "cache_reported_input_tokens",
        ),
        requests: aiMetricColumns.requests.as("requests"),
        pendingRequests:
          sql<number>`count(*) filter (where ${creditEntry.state} = 'pending')::int`.as(
            "pending_requests",
          ),
        needsReview:
          sql<boolean>`coalesce(bool_or(${creditEntry.state} = 'review'), false)`.as(
            "needs_review",
          ),
      })
      .from(creditEntry)
      .where(and(aiScopeCondition, aiDateCondition))
      .groupBy(
        sql`grouping sets ((), (${aiDayExpr}), (${aiModel}), (${aiProvider}), (${aiModel}, ${aiProvider}), (${creditEntry.projectId}), (${creditEntry.userId}))`,
      ),
  );
  const aiQuery = db
    .with(aiAggregate)
    .select({
      ...getColumns(aiAggregate),
      projectName: project.name,
      name: user.name,
      email: user.email,
    })
    .from(aiAggregate)
    .leftJoin(project, eq(project.id, aiAggregate.projectId))
    .leftJoin(user, eq(user.id, aiAggregate.userId));
  const compileQuery = projectIds.length
    ? db
        .select({
          slice: sql<
            "day" | "project"
          >`case when grouping(${compileDayExpr}) = 0 then 'day' else 'project' end`,
          day: compileDayExpr,
          projectId: projectJob.projectId,
          ...compileMetricColumns,
        })
        .from(projectJob)
        .where(compilePeriodWhere)
        .groupBy(
          sql`grouping sets ((${compileDayExpr}), (${projectJob.projectId}))`,
        )
    : Promise.resolve([]);

  const [
    capSettings,
    aiRows,
    compileRows,
    storageProjectRows,
    orgMembers,
    invoicesResult,
    catalog,
  ] = await Promise.all([
    selectedOrg
      ? getOrganizationAiSettings(db, selectedOrg.id)
      : getAiSettings(db, userId),
    aiQuery,
    compileQuery,
    projectIds.length
      ? db
          .select({
            projectId: projectNode.projectId,
            bytes: sql<string>`coalesce(sum(${projectNode.sizeBytes}), 0)`,
          })
          .from(projectNode)
          .where(
            and(
              inArray(projectNode.projectId, projectIds),
              isNull(projectNode.deletedAt),
            ),
          )
          .groupBy(projectNode.projectId)
          .orderBy(desc(sql`coalesce(sum(${projectNode.sizeBytes}), 0)`))
      : Promise.resolve([]),
    selectedOrg
      ? db
          .select({ createdAt: member.createdAt })
          .from(member)
          .where(eq(member.organizationId, selectedOrg.id))
          .orderBy(asc(member.createdAt))
      : Promise.resolve([]),
    fetchStripeInvoices(stripeClient, primaryCustomerId),
    models
      ? models().catch((error: unknown) => {
          console.error({ event: "ai_models_unavailable", error });
          return null;
        })
      : Promise.resolve(null),
  ]);
  const controls = selectedOrg
    ? await organizationAiControls(db, {
        organizationId: selectedOrg.id,
        now,
        models: catalog,
      })
    : null;

  // Savings come from each model's catalog cache prices, so they are summed
  // per model and provider, then up to each breakdown.
  const prices = catalog && new Map(catalog.map((model) => [model.id, model]));
  const cacheSavings = (key: "model" | "provider") => {
    const sums = new Map<string | null, number>();
    for (const row of aiRows)
      if (row.slice === "model_provider" && prices)
        sums.set(
          row[key],
          (sums.get(row[key]) ?? 0) +
            cacheSavingsNanos(
              row.model ? prices.get(row.model) : undefined,
              row.cachedInputTokens,
              row.cacheWriteInputTokens,
            ),
        );
    return (value: string | null) =>
      prices ? roundDollars((sums.get(value) ?? 0) / nanoDollars) : null;
  };
  const modelSavings = cacheSavings("model");
  const providerSavings = cacheSavings("provider");

  const bySpend = (
    a: { chargedNanos: string; reservedNanos: string },
    b: { chargedNanos: string; reservedNanos: string },
  ) =>
    Number(b.chargedNanos) +
    Number(b.reservedNanos) -
    Number(a.chargedNanos) -
    Number(a.reservedNanos);
  const aiSlice = (slice: AiSlice) =>
    aiRows.filter((row) => row.slice === slice);
  const aiTotals = aiSlice("total")[0];
  const aiDailyRows = aiSlice("day");
  const aiModelRows = aiSlice("model").sort(bySpend);
  const aiProviderRows = aiSlice("provider").sort(bySpend);
  const aiProjectRows = aiSlice("project").sort(bySpend);
  const aiMemberRows = selectedOrg ? aiSlice("member").sort(bySpend) : [];
  const compileDailyRows = compileRows.filter((row) => row.slice === "day");
  const compileProjectRows = compileRows
    .filter((row) => row.slice === "project")
    .sort((a, b) => b.total - a.total);
  const monthlyCapDollars = roundDollars(
    capSettings.monthlyCapNanos / nanoDollars,
  );
  const spentDollars = roundDollars(
    Number(aiTotals?.chargedNanos ?? 0) / nanoDollars,
  );
  const reservedDollars = roundDollars(
    Number(aiTotals?.reservedNanos ?? 0) / nanoDollars,
  );
  const totalProjectedDollars = roundDollars(spentDollars + reservedDollars);

  const dailyAi = buildDailyAiSeries(
    resolved.days,
    aiDailyRows.map((row) => ({
      day: row.day,
      chargedNanos: Number(row.chargedNanos),
      reservedNanos: Number(row.reservedNanos),
      inputTokens: row.inputTokens,
      outputTokens: row.outputTokens,
      requests: row.requests,
    })),
  );

  const dailyCompiles = buildDailyCompileSeries(
    resolved.days,
    compileDailyRows.map((row) => ({
      day: row.day,
      succeeded: row.succeeded,
      failed: row.failed,
      total: row.total,
      durationMs: Number(row.durationMs),
    })),
  );

  const compileTotals = compileDailyRows.reduce(
    (acc, row) => ({
      total: acc.total + row.total,
      succeeded: acc.succeeded + row.succeeded,
      failed: acc.failed + row.failed,
      durationMs: acc.durationMs + Number(row.durationMs),
    }),
    { total: 0, succeeded: 0, failed: 0, durationMs: 0 },
  );

  let totalStorageBytes = 0n;
  const storageByProject = storageProjectRows.map((row) => {
    const bytes = BigInt(row.bytes);
    totalStorageBytes += bytes;
    return {
      projectId: row.projectId,
      projectName: projectNameById.get(row.projectId) ?? "Untitled project",
      sourceBytes: row.bytes,
    };
  });

  let seatsSection: UsageDashboard["seats"] = null;
  if (selectedOrg) {
    const memberCount = orgMembers.length;
    const currentSeats = activeSubscription?.seats ?? memberCount;
    const events: SeatChangeEvent[] = orgMembers.map((m, index) => ({
      createdAt: m.createdAt,
      seats: index + 1,
      source: "membership" as const,
    }));
    seatsSection = {
      currentSeats,
      memberCount,
      monthlyRateUsd: plans.team.monthlyUsd,
      history: buildSeatHistorySeries({
        days: resolved.days,
        events,
        currentSeats,
        todayKey: utcDayKey(now),
      }),
    };
  }

  const formatAiMetrics = (row: (typeof aiRows)[number]) => ({
    chargedDollars: roundDollars(Number(row.chargedNanos) / nanoDollars),
    reservedDollars: roundDollars(Number(row.reservedNanos) / nanoDollars),
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    requests: row.requests,
    cache: promptCacheMetrics(row),
  });

  return {
    scope,
    payerLabel: selectedOrg ? selectedOrg.name : "Personal",
    organization: selectedOrg
      ? { id: selectedOrg.id, name: selectedOrg.name }
      : null,
    organizations: adminOrganizations,
    period: {
      id: resolved.id,
      label: resolved.label,
      startIso: resolved.start.toISOString(),
      endIso: resolved.end.toISOString(),
      isCalendarMonth: resolved.isCalendarMonth,
    },
    ai: {
      monthlyCapDollars,
      spentDollars,
      reservedDollars,
      totalProjectedDollars,
      capUtilizationPercent: computeCapUtilizationPercent(
        totalProjectedDollars,
        monthlyCapDollars,
      ),
      pendingRequests: aiTotals?.pendingRequests ?? 0,
      needsReview: aiTotals?.needsReview ?? false,
      totalInputTokens: aiTotals?.inputTokens ?? 0,
      totalOutputTokens: aiTotals?.outputTokens ?? 0,
      daily: dailyAi,
      cache: promptCacheMetrics(
        aiTotals ?? {
          cachedInputTokens: 0,
          cacheWriteInputTokens: 0,
          cacheReportedInputTokens: 0,
        },
      ),
      cacheSavingsDollars: prices
        ? roundDollars(
            aiModelRows.reduce(
              (sum, row) => sum + (modelSavings(row.model) ?? 0),
              0,
            ),
          )
        : null,
      provider: provider ?? null,
      byModel: aiModelRows.map((row) => ({
        model: row.model ?? "",
        ...formatAiMetrics(row),
        cacheSavingsDollars: modelSavings(row.model),
      })),
      byProvider: aiProviderRows.map((row) => ({
        provider: row.provider,
        ...formatAiMetrics(row),
        cacheSavingsDollars: providerSavings(row.provider),
      })),
      byProject: aiProjectRows.map((row) => ({
        projectId: row.projectId ?? "",
        projectName: row.projectName ?? "Deleted project",
        ...formatAiMetrics(row),
      })),
      byMember: aiMemberRows.map((row) => ({
        userId: row.userId ?? "",
        name: row.name ?? "Deleted user",
        email: row.email ?? "",
        ...formatAiMetrics(row),
      })),
    },
    compiles: {
      total: compileTotals.total,
      succeeded: compileTotals.succeeded,
      failed: compileTotals.failed,
      totalMinutes: roundMinutes(compileTotals.durationMs),
      daily: dailyCompiles,
      byProject: compileProjectRows.map((row) => ({
        projectId: row.projectId,
        projectName: projectNameById.get(row.projectId) ?? "Untitled project",
        total: row.total,
        succeeded: row.succeeded,
        failed: row.failed,
        minutes: roundMinutes(Number(row.durationMs)),
      })),
    },
    storage: {
      sourceBytes: totalStorageBytes.toString(),
      projectCount: projectIds.length,
      byProject: storageByProject,
    },
    seats: seatsSection,
    controls,
    billing: {
      hasStripeCustomer: primaryCustomerId !== null,
      subscriptionStatus: activeSubscription?.status ?? null,
      plan: activeSubscription?.plan ?? null,
      periodEnd: activeSubscription?.periodEnd
        ? activeSubscription.periodEnd.toISOString()
        : null,
      cancelAtPeriodEnd: Boolean(activeSubscription?.cancelAtPeriodEnd),
      estimatedInvoice:
        estimatedInvoice ??
        unavailableEstimatedInvoice(primaryCustomerId !== null),
      invoices: invoicesResult,
    },
  };
}
