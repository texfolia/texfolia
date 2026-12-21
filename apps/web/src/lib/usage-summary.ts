export type UsageMeterId = "storage" | "ai" | "compile";

export interface UsageMeterSummary {
  id: UsageMeterId;
  label: string;
  usedLabel: string;
  limitLabel: string;
  detail: string;
  percent: number;
  href: string;
}

export type PlanTier = "free" | "pro" | "team";

export const PLAN_LIMITS: Record<
  PlanTier,
  { storageBytes: number; aiNanos: number; compileSeconds: number }
> = {
  free: {
    storageBytes: 500 * 1024 * 1024,
    aiNanos: 2_000_000_000,
    compileSeconds: 60 * 60,
  },
  pro: {
    storageBytes: 10 * 1024 * 1024 * 1024,
    aiNanos: 20_000_000_000,
    compileSeconds: 10 * 60 * 60,
  },
  team: {
    storageBytes: 50 * 1024 * 1024 * 1024,
    aiNanos: 50_000_000_000,
    compileSeconds: 30 * 60 * 60,
  },
};

export function formatStorageBytes(bytes: number): string {
  const safe = Math.max(0, bytes);
  if (safe >= 1024 * 1024 * 1024) {
    const gb = safe / (1024 * 1024 * 1024);
    return `${gb >= 10 ? Math.round(gb) : gb.toFixed(1)} GB`;
  }
  if (safe >= 1024 * 1024) {
    const mb = safe / (1024 * 1024);
    return `${mb >= 100 ? Math.round(mb) : mb.toFixed(1)} MB`;
  }
  if (safe >= 1024) {
    return `${Math.round(safe / 1024)} KB`;
  }
  return `${Math.round(safe)} B`;
}

export function formatUsdFromNanos(nanos: number): string {
  const dollars = Math.max(0, nanos) / 1e9;
  return `$${dollars.toFixed(2)}`;
}

export function formatCompileDuration(seconds: number): string {
  const mins = Math.max(0, Math.round(seconds / 60));
  if (mins >= 60 && mins % 60 === 0) {
    return `${mins / 60} hr`;
  }
  return `${mins} min`;
}

function clampPercent(used: number, limit: number): number {
  if (limit <= 0) return used > 0 ? 100 : 0;
  return Math.max(0, Math.min(100, Math.round((used / limit) * 100)));
}

export function buildUsageMeters(input: {
  plan: PlanTier;
  storageBytes: number;
  aiSpentNanos: number;
  aiCapNanos?: number | null;
  compileSeconds: number;
}): UsageMeterSummary[] {
  const limits = PLAN_LIMITS[input.plan] ?? PLAN_LIMITS.free;
  const aiLimitNanos =
    input.aiCapNanos !== null &&
    input.aiCapNanos !== undefined &&
    input.aiCapNanos > 0
      ? input.aiCapNanos
      : limits.aiNanos;

  const storageUsed = formatStorageBytes(input.storageBytes);
  const storageLimit = formatStorageBytes(limits.storageBytes);
  const aiUsed = formatUsdFromNanos(input.aiSpentNanos);
  const aiLimit = formatUsdFromNanos(aiLimitNanos);
  const compileUsed = formatCompileDuration(input.compileSeconds);
  const compileLimit = formatCompileDuration(limits.compileSeconds);

  return [
    {
      id: "storage",
      label: "Storage",
      usedLabel: storageUsed,
      limitLabel: storageLimit,
      detail: `${storageUsed} of ${storageLimit}`,
      percent: clampPercent(input.storageBytes, limits.storageBytes),
      href: "/settings/usage",
    },
    {
      id: "ai",
      label: "AI",
      usedLabel: aiUsed,
      limitLabel: aiLimit,
      detail: `${aiUsed} of ${aiLimit}`,
      percent: clampPercent(input.aiSpentNanos, aiLimitNanos),
      href: "/settings/ai",
    },
    {
      id: "compile",
      label: "Compile",
      usedLabel: compileUsed,
      limitLabel: compileLimit,
      detail: `${compileUsed} of ${compileLimit}`,
      percent: clampPercent(input.compileSeconds, limits.compileSeconds),
      href: "/settings/preferences?section=compile",
    },
  ];
}
