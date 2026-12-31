import {
  formatCompileDuration,
  formatStorageBytes,
  formatUsdFromNanos,
} from "#lib/billing/pricing.ts";

export const usageMeterIds = ["ai", "compile", "storage"] as const;
export type UsageMeterId = (typeof usageMeterIds)[number];

export interface UsageMeterSummary {
  id: UsageMeterId;
  label: string;
  usedLabel: string;
  limitLabel: string;
  detail: string;
  percent: number;
  href: string;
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
      id: "ai",
      label: "AI",
      usedLabel: aiUsed,
      limitLabel: aiLimit,
      detail: `${aiUsed} of ${aiLimit}`,
      percent: clampPercent(input.aiSpentNanos, limits.aiNanos),
      href: "/settings/usage?meter=ai",
    },
    {
      id: "compile",
      label: "Compile time",
      usedLabel: compileUsed,
      limitLabel: compileLimit,
      detail: `${compileUsed} of ${compileLimit}`,
      percent: clampPercent(input.compileSeconds, limits.compileSeconds),
      href: "/settings/usage?meter=compile",
    },
    {
      id: "storage",
      label: "Storage",
      usedLabel: storageUsed,
      limitLabel: storageLimit,
      detail: `${storageUsed} of ${storageLimit}`,
      percent: clampPercent(input.storageBytes, limits.storageBytes),
      href: "/settings/usage?meter=storage",
    },
  ];
}
