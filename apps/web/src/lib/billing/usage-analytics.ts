import * as v from "valibot";

import type { AiModel } from "#/lib/ai/schema";

import { aiMarkupPercent, nanoDollars } from "./usage";

export const usagePeriods = [
  "current_month",
  "previous_month",
  "last_30_days",
  "last_90_days",
] as const;

export type UsagePeriod = (typeof usagePeriods)[number];

export type ResolvedUsagePeriod = {
  id: UsagePeriod;
  label: string;
  start: Date;
  /** Exclusive upper bound for queries. */
  end: Date;
  /** Inclusive UTC YYYY-MM-DD day keys covering the chart axis. */
  days: string[];
  /** True when the period is a single UTC calendar month (matches monthly cap). */
  isCalendarMonth: boolean;
};

export type DailyAiPoint = {
  date: string;
  chargedDollars: number;
  reservedDollars: number;
  cumulativeDollars: number;
  inputTokens: number;
  outputTokens: number;
  requests: number;
};

/** What the providers' prompt caches did for a set of requests. */
export type PromptCacheMetrics = {
  cachedInputTokens: number;
  cacheWriteInputTokens: number;
  /** Cached share of input, over requests that reported cache counts. */
  hitRatePercent: number | null;
};

type AiMetrics = {
  chargedDollars: number;
  reservedDollars: number;
  inputTokens: number;
  outputTokens: number;
  requests: number;
  cache: PromptCacheMetrics;
};

type CacheSavings = {
  /**
   * Estimated from the catalog's current cache prices, after markup; negative
   * when cache writes cost more than reads saved. Null without the catalog.
   */
  cacheSavingsDollars: number | null;
};

type AiModelBreakdown = AiMetrics & CacheSavings & { model: string };

type AiProviderBreakdown = AiMetrics &
  CacheSavings & {
    /** Null until a request is priced, or for requests from before NAT-605. */
    provider: string | null;
  };

type AiProjectBreakdown = AiMetrics & {
  projectId: string;
  projectName: string;
};

type AiMemberBreakdown = AiMetrics & {
  userId: string;
  name: string;
  email: string;
};

export type OrganizationAiControls = {
  monthlyCapDollars: number;
  /** This calendar month, charged or reserved, whatever period the page shows. */
  monthSpentDollars: number;
  /** Null allows every model. */
  allowedModels: string[] | null;
  /** Whether owners and admins see members' private chat titles. */
  privateChatTitlesVisible: boolean;
  /** The models on offer; null when the catalog could not be loaded. */
  models: { id: string; name: string }[] | null;
  members: {
    userId: string;
    name: string;
    email: string;
    role: "member" | "admin" | "owner";
    assistantEnabled: boolean;
    monthlyCapDollars: number | null;
    monthSpentDollars: number;
    /** Of the member's cap, or of the shared cap when they have none. */
    capUsedPercent: number;
  }[];
};

const filterValue = v.optional(
  v.pipe(v.string(), v.minLength(1), v.maxLength(200)),
);

/** Narrows the detail view; each matches one breakdown row or a chat. */
export const usageRunFiltersSchema = v.object({
  memberId: filterValue,
  projectId: filterValue,
  model: filterValue,
  provider: filterValue,
  threadId: filterValue,
});
export type UsageRunFilters = v.InferOutput<typeof usageRunFiltersSchema>;

/** One assistant turn, with its requests' totals. */
export type UsageRun = {
  id: string;
  createdAt: string;
  durationMs: number | null;
  status: "running" | "succeeded" | "failed" | "aborted";
  userId: string;
  memberName: string;
  memberEmail: string;
  projectId: string;
  projectName: string;
  threadId: string | null;
  /** Null for one-shot runs and runs from before chats were recorded. */
  chatTitle: string | null;
  model: string;
  provider: string | null;
  requests: number;
  pendingRequests: number;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  chargedDollars: number;
  reservedDollars: number;
};

export type UsageRunsPage = {
  scope: "personal" | "organization";
  payerLabel: string;
  organization: { id: string; name: string } | null;
  period: { id: UsagePeriod; label: string };
  runs: UsageRun[];
  /** Pass back as `cursor` for the next page; null on the last one. */
  nextCursor: string | null;
};

export type UsageRunRequest = {
  id: string;
  createdAt: string;
  model: string;
  provider: string | null;
  status: "pending" | "priced" | "reported" | "needs_review";
  inputTokens: number | null;
  cachedInputTokens: number | null;
  cacheWriteInputTokens: number | null;
  outputTokens: number | null;
  chargedDollars: number | null;
  reservedDollars: number;
};

export type DailyCompilePoint = {
  date: string;
  succeeded: number;
  failed: number;
  total: number;
  minutes: number;
};

type ProjectCompileBreakdown = {
  projectId: string;
  projectName: string;
  total: number;
  succeeded: number;
  failed: number;
  minutes: number;
};

type ProjectStorageBreakdown = {
  projectId: string;
  projectName: string;
  sourceBytes: string;
};

export type SeatHistoryPoint = {
  date: string;
  seats: number;
  source: "audit" | "membership" | "current";
};

export type StripeMeterSummary = {
  status: "ok" | "unavailable";
  totalDollars: number | null;
  daily: { date: string; dollars: number }[];
  note?: string;
};

type EstimatedInvoiceLine = {
  description: string;
  amountDollars: number;
  quantity: number | null;
};

export type EstimatedInvoice = {
  status: "available" | "unavailable";
  subtotalDollars: number | null;
  taxDollars: number | null;
  totalDollars: number | null;
  currency: string;
  periodStart: string | null;
  periodEnd: string | null;
  lines: EstimatedInvoiceLine[];
  note?: string;
};

export type InvoiceRecord = {
  id: string;
  number: string | null;
  createdAt: string;
  status: string | null;
  subtotalDollars: number;
  taxDollars: number;
  totalDollars: number;
  currency: string;
  hostedInvoiceUrl: string | null;
  invoicePdf: string | null;
};

export type UsageDashboard = {
  scope: "personal" | "organization";
  payerLabel: string;
  organization: { id: string; name: string } | null;
  organizations: { id: string; name: string }[];
  period: {
    id: UsagePeriod;
    label: string;
    startIso: string;
    endIso: string;
    isCalendarMonth: boolean;
  };
  ai: {
    monthlyCapDollars: number;
    spentDollars: number;
    reservedDollars: number;
    totalProjectedDollars: number;
    capUtilizationPercent: number;
    pendingRequests: number;
    needsReview: boolean;
    totalInputTokens: number;
    totalOutputTokens: number;
    cache: PromptCacheMetrics;
    cacheSavingsDollars: number | null;
    /** The provider the AI figures are limited to, if any. */
    provider: string | null;
    daily: DailyAiPoint[];
    byModel: AiModelBreakdown[];
    byProvider: AiProviderBreakdown[];
    byProject: AiProjectBreakdown[];
    byMember: AiMemberBreakdown[];
    stripeMeterSummary: StripeMeterSummary;
  };
  compiles: {
    total: number;
    succeeded: number;
    failed: number;
    totalMinutes: number;
    daily: DailyCompilePoint[];
    byProject: ProjectCompileBreakdown[];
  };
  storage: {
    sourceBytes: string;
    projectCount: number;
    byProject: ProjectStorageBreakdown[];
  };
  seats: {
    currentSeats: number;
    memberCount: number;
    monthlyRateUsd: number;
    history: SeatHistoryPoint[];
  } | null;
  /** Organization scope only. */
  controls: OrganizationAiControls | null;
  billing: {
    hasStripeCustomer: boolean;
    subscriptionStatus: string | null;
    plan: string | null;
    periodEnd: string | null;
    cancelAtPeriodEnd: boolean;
    estimatedInvoice: EstimatedInvoice;
    invoices: {
      status: "ok" | "unavailable";
      items: InvoiceRecord[];
      note?: string;
    };
  };
};

export function utcDayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function enumerateUtcDays(start: Date, endExclusive: Date): string[] {
  const days: string[] = [];
  const cursor = new Date(
    Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()),
  );
  while (cursor < endExclusive) {
    days.push(utcDayKey(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

const monthFormatter = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

export function resolveUsagePeriod(
  period: UsagePeriod = "current_month",
  now = new Date(),
): ResolvedUsagePeriod {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const day = now.getUTCDate();
  const tomorrowUtc = new Date(Date.UTC(year, month, day + 1));

  if (period === "current_month") {
    const start = new Date(Date.UTC(year, month, 1));
    const end = new Date(Date.UTC(year, month + 1, 1));
    const chartEnd = tomorrowUtc < end ? tomorrowUtc : end;
    return {
      id: period,
      label: `${monthFormatter.format(start)} (UTC)`,
      start,
      end,
      days: enumerateUtcDays(start, chartEnd),
      isCalendarMonth: true,
    };
  }

  if (period === "previous_month") {
    const start = new Date(Date.UTC(year, month - 1, 1));
    const end = new Date(Date.UTC(year, month, 1));
    return {
      id: period,
      label: `${monthFormatter.format(start)} (UTC)`,
      start,
      end,
      days: enumerateUtcDays(start, end),
      isCalendarMonth: true,
    };
  }

  const spanDays = period === "last_30_days" ? 30 : 90;
  const start = new Date(Date.UTC(year, month, day - (spanDays - 1)));
  return {
    id: period,
    label:
      period === "last_30_days" ? "Last 30 days (UTC)" : "Last 90 days (UTC)",
    start,
    end: tomorrowUtc,
    days: enumerateUtcDays(start, tomorrowUtc),
    isCalendarMonth: false,
  };
}

export function roundDollars(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

export function roundMinutes(ms: number): number {
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return Math.round((ms / 60_000) * 100) / 100;
}

/**
 * What a model's prompt cache saved, at its list prices after markup: cache
 * reads cost less than input, cache writes can cost more. Tokens of a model
 * without catalog cache prices count as saving nothing.
 */
export function cacheSavingsNanos(
  prices:
    | Pick<AiModel, "inputPrice" | "cacheReadPrice" | "cacheWritePrice">
    | undefined,
  cachedTokens: number,
  cacheWriteTokens: number,
) {
  if (!prices) return 0;
  const read =
    cachedTokens *
    (prices.inputPrice - (prices.cacheReadPrice ?? prices.inputPrice));
  const write =
    cacheWriteTokens *
    (prices.inputPrice - (prices.cacheWritePrice ?? prices.inputPrice));
  return Math.round(
    ((read + write) * nanoDollars * (100 + aiMarkupPercent)) / 100,
  );
}

export function promptCacheMetrics(row: {
  cachedInputTokens: number;
  cacheWriteInputTokens: number;
  cacheReportedInputTokens: number;
}): PromptCacheMetrics {
  return {
    cachedInputTokens: row.cachedInputTokens,
    cacheWriteInputTokens: row.cacheWriteInputTokens,
    hitRatePercent:
      row.cacheReportedInputTokens > 0
        ? Math.min(
            100,
            Math.round(
              (row.cachedInputTokens / row.cacheReportedInputTokens) * 1000,
            ) / 10,
          )
        : null,
  };
}

export function computeCapUtilizationPercent(
  projectedDollars: number,
  monthlyCapDollars: number,
): number {
  if (monthlyCapDollars <= 0) return projectedDollars > 0 ? 100 : 0;
  return Math.round((projectedDollars / monthlyCapDollars) * 1000) / 10;
}

export type RawDailyAiRow = {
  day: string;
  chargedNanos: number;
  reservedNanos: number;
  inputTokens: number;
  outputTokens: number;
  requests: number;
};

export function buildDailyAiSeries(
  days: string[],
  rows: RawDailyAiRow[],
): DailyAiPoint[] {
  const byDay = new Map<string, RawDailyAiRow>();
  for (const row of rows) {
    byDay.set(row.day, row);
  }
  let cumulativeNanos = 0;
  return days.map((date) => {
    const row = byDay.get(date);
    const chargedNanos = row?.chargedNanos ?? 0;
    const reservedNanos = row?.reservedNanos ?? 0;
    cumulativeNanos += chargedNanos + reservedNanos;
    return {
      date,
      chargedDollars: roundDollars(chargedNanos / nanoDollars),
      reservedDollars: roundDollars(reservedNanos / nanoDollars),
      cumulativeDollars: roundDollars(cumulativeNanos / nanoDollars),
      inputTokens: row?.inputTokens ?? 0,
      outputTokens: row?.outputTokens ?? 0,
      requests: row?.requests ?? 0,
    };
  });
}

export type RawDailyCompileRow = {
  day: string;
  succeeded: number;
  failed: number;
  total: number;
  durationMs: number;
};

export function buildDailyCompileSeries(
  days: string[],
  rows: RawDailyCompileRow[],
): DailyCompilePoint[] {
  const byDay = new Map<string, RawDailyCompileRow>();
  for (const row of rows) {
    byDay.set(row.day, row);
  }
  return days.map((date) => {
    const row = byDay.get(date);
    return {
      date,
      succeeded: row?.succeeded ?? 0,
      failed: row?.failed ?? 0,
      total: row?.total ?? 0,
      minutes: roundMinutes(row?.durationMs ?? 0),
    };
  });
}

export type SeatChangeEvent = {
  createdAt: Date;
  seats: number;
  source: "audit" | "membership";
};

/**
 * Builds a daily seat-count series over `days` from historical seat events
 * (organization audit events and/or member join timestamps) and the current
 * seat count.
 */
export function buildSeatHistorySeries({
  days,
  events,
  currentSeats,
  todayKey,
}: {
  days: string[];
  events: SeatChangeEvent[];
  currentSeats: number;
  todayKey: string;
}): SeatHistoryPoint[] {
  if (!days.length) return [];
  const sorted = [...events].sort(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
  );
  const firstDay = days[0]!;
  let activeSeats: number | null = null;
  let activeSource: SeatHistoryPoint["source"] = "current";
  const eventsByDay = new Map<string, SeatChangeEvent>();

  for (const event of sorted) {
    const key = utcDayKey(event.createdAt);
    if (key < firstDay) {
      activeSeats = event.seats;
      activeSource = event.source;
    } else {
      eventsByDay.set(key, event);
    }
  }

  // If no historical event preceded the window, seed with currentSeats only if
  // there are no events at all; otherwise start from 0 until the first event.
  if (activeSeats === null && eventsByDay.size === 0) {
    activeSeats = currentSeats;
    activeSource = "current";
  }

  return days.map((date) => {
    const event = eventsByDay.get(date);
    if (event) {
      activeSeats = event.seats;
      activeSource = event.source;
    }
    if (date === todayKey) {
      return { date, seats: currentSeats, source: "current" };
    }
    return {
      date,
      seats: activeSeats ?? 0,
      source: activeSource,
    };
  });
}

const formulaPrefix = /^[=+\-@\t\r]/;

export function escapeCsvCell(
  value: string | number | null | undefined,
): string {
  if (value === null || value === undefined) return "";
  let str = String(value);
  if (typeof value === "string" && formulaPrefix.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

const CSV_HEADERS = [
  "record_type",
  "date",
  "payer",
  "member",
  "project",
  "model",
  "provider",
  "charged_usd_pre_tax",
  "reserved_usd_pre_tax",
  "cumulative_usd_pre_tax",
  "input_tokens",
  "output_tokens",
  "cached_input_tokens",
  "cache_write_input_tokens",
  "cache_hit_rate_percent",
  "cache_savings_usd_estimate",
  "ai_requests",
  "compiles_succeeded",
  "compiles_failed",
  "compile_minutes",
  "storage_bytes",
  "seats",
  "invoice_subtotal_usd",
  "invoice_tax_usd",
  "invoice_total_usd",
  "invoice_status",
] as const;

type CsvHeader = (typeof CSV_HEADERS)[number];

export function formatUsageCsv(dashboard: UsageDashboard): string {
  const rows: string[] = [CSV_HEADERS.join(",")];
  const payer = dashboard.payerLabel;
  // A provider filter applies to every AI row.
  const provider = dashboard.ai.provider ?? undefined;
  const pushRow = (
    record_type: string,
    values: Partial<Record<CsvHeader, string | number | null | undefined>>,
  ) => {
    const full: Partial<Record<CsvHeader, string | number | null | undefined>> =
      { record_type, payer, provider, ...values };
    rows.push(
      CSV_HEADERS.map((header) => escapeCsvCell(full[header] ?? "")).join(","),
    );
  };
  const aiCells = (item: {
    chargedDollars: number;
    reservedDollars: number;
    inputTokens: number;
    outputTokens: number;
    requests: number;
    cache?: PromptCacheMetrics;
    cacheSavingsDollars?: number | null;
  }) => ({
    charged_usd_pre_tax: item.chargedDollars.toFixed(6),
    reserved_usd_pre_tax: item.reservedDollars.toFixed(6),
    input_tokens: item.inputTokens,
    output_tokens: item.outputTokens,
    ai_requests: item.requests,
    ...(item.cache && {
      cached_input_tokens: item.cache.cachedInputTokens,
      cache_write_input_tokens: item.cache.cacheWriteInputTokens,
      cache_hit_rate_percent: item.cache.hitRatePercent?.toFixed(1) ?? "",
    }),
    cache_savings_usd_estimate: item.cacheSavingsDollars?.toFixed(6),
  });
  const compileByDay = new Map(
    dashboard.compiles.daily.map((point) => [point.date, point]),
  );
  const seatsByDay = new Map(
    (dashboard.seats?.history ?? []).map((point) => [point.date, point.seats]),
  );

  for (const day of dashboard.ai.daily) {
    const compile = compileByDay.get(day.date);
    pushRow("daily", {
      date: day.date,
      ...aiCells(day),
      cumulative_usd_pre_tax: day.cumulativeDollars.toFixed(6),
      compiles_succeeded: compile?.succeeded ?? 0,
      compiles_failed: compile?.failed ?? 0,
      compile_minutes: compile ? compile.minutes.toFixed(2) : "0.00",
      seats: seatsByDay.get(day.date) ?? "",
    });
  }
  for (const item of dashboard.ai.byModel)
    pushRow("ai_by_model", { model: item.model, ...aiCells(item) });
  for (const item of dashboard.ai.byProvider)
    pushRow("ai_by_provider", {
      provider: item.provider ?? "unknown",
      ...aiCells(item),
    });
  for (const item of dashboard.ai.byProject)
    pushRow("ai_by_project", { project: item.projectName, ...aiCells(item) });
  for (const item of dashboard.ai.byMember)
    pushRow("ai_by_member", {
      member: item.email || item.name,
      ...aiCells(item),
    });
  for (const item of dashboard.compiles.byProject)
    pushRow("compiles_by_project", {
      project: item.projectName,
      compiles_succeeded: item.succeeded,
      compiles_failed: item.failed,
      compile_minutes: item.minutes.toFixed(2),
    });
  for (const item of dashboard.storage.byProject)
    pushRow("storage_by_project", {
      project: item.projectName,
      storage_bytes: item.sourceBytes,
    });
  for (const invoice of dashboard.billing.invoices.items)
    pushRow("invoice", {
      date: invoice.createdAt.slice(0, 10),
      invoice_subtotal_usd: invoice.subtotalDollars.toFixed(2),
      invoice_tax_usd: invoice.taxDollars.toFixed(2),
      invoice_total_usd: invoice.totalDollars.toFixed(2),
      invoice_status: invoice.status ?? "",
    });

  return `${rows.join("\n")}\n`;
}

const RUN_CSV_HEADERS = [
  "started_at",
  "run_id",
  "payer",
  "member",
  "project",
  "chat",
  "model",
  "provider",
  "status",
  "duration_seconds",
  "ai_requests",
  "input_tokens",
  "cached_input_tokens",
  "output_tokens",
  "charged_usd_pre_tax",
  "reserved_usd_pre_tax",
] as const;

/** The detail view's runs as CSV, one row per run. */
export function formatUsageRunsCsv(runs: UsageRun[], payer: string): string {
  const rows: string[] = [RUN_CSV_HEADERS.join(",")];
  for (const run of runs) {
    const cells: Record<(typeof RUN_CSV_HEADERS)[number], string | number> = {
      started_at: run.createdAt,
      run_id: run.id,
      payer,
      member: run.memberEmail || run.memberName,
      project: run.projectName,
      chat: run.chatTitle ?? "",
      model: run.model,
      provider: run.provider ?? "",
      status: run.status,
      duration_seconds:
        run.durationMs === null ? "" : (run.durationMs / 1000).toFixed(1),
      ai_requests: run.requests,
      input_tokens: run.inputTokens,
      cached_input_tokens: run.cachedInputTokens,
      output_tokens: run.outputTokens,
      charged_usd_pre_tax: run.chargedDollars.toFixed(6),
      reserved_usd_pre_tax: run.reservedDollars.toFixed(6),
    };
    rows.push(
      RUN_CSV_HEADERS.map((header) => escapeCsvCell(cells[header])).join(","),
    );
  }
  return `${rows.join("\n")}\n`;
}
