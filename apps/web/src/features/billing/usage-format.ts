import type {
  PromptCacheMetrics,
  UsagePeriod,
  UsageRunFilters,
} from "#/features/billing/usage-analytics";

/** The detail view's search: whose runs, over which period, narrowed how. */
export type UsageRunsSearch = UsageRunFilters & {
  organizationId?: string;
  period?: UsagePeriod;
};

export const formatUsd = (amount: number, maxFractionDigits = 4) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: Math.min(2, maxFractionDigits),
    maximumFractionDigits: maxFractionDigits,
  }).format(amount);

export const formatCompactNumber = (value: number) =>
  new Intl.NumberFormat("en-US", {
    notation: value >= 10_000 ? "compact" : "standard",
    maximumFractionDigits: 1,
  }).format(value);

export function formatHitRate(
  cache: Pick<PromptCacheMetrics, "hitRatePercent">,
) {
  return cache.hitRatePercent === null ? "—" : `${cache.hitRatePercent}%`;
}
