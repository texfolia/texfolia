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
  limits: { storageBytes: number; aiNanos: number; compileSeconds: number };
  storageBytes: number;
  aiSpentNanos: number;
  compileSeconds: number;
}): UsageMeterSummary[] {
  const { limits } = input;

  const storageUsed = formatStorageBytes(input.storageBytes);
  const storageLimit = formatStorageBytes(limits.storageBytes);
  const aiUsed = formatUsdFromNanos(input.aiSpentNanos);
  const aiLimit = formatUsdFromNanos(limits.aiNanos);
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
      percent: clampPercent(input.aiSpentNanos, limits.aiNanos),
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
