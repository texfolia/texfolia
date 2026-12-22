import { describe, expect, test } from "bun:test";

import {
  buildUsageMeters,
  formatCompileDuration,
  formatStorageBytes,
  formatUsdFromNanos,
} from "./usage-summary.ts";

describe("usage summary helpers", () => {
  test("formats storage bytes across units", () => {
    expect(formatStorageBytes(0)).toBe("0 B");
    expect(formatStorageBytes(12_800)).toBe("13 KB");
    expect(formatStorageBytes(12.4 * 1024 * 1024)).toBe("12.4 MB");
    expect(formatStorageBytes(2.5 * 1024 * 1024 * 1024)).toBe("2.5 GB");
  });

  test("formats USD from nanos and compile durations", () => {
    expect(formatUsdFromNanos(400_000_000)).toBe("$0.40");
    expect(formatCompileDuration(0)).toBe("0 min");
    expect(formatCompileDuration(480)).toBe("8 min");
    expect(formatCompileDuration(3600)).toBe("1 hr");
  });

  test("builds storage, AI, and compile meters with clamped percentages and settings links", () => {
    const meters = buildUsageMeters({
      limits: {
        storageBytes: 500 * 1024 * 1024,
        aiNanos: 2_000_000_000,
        compileSeconds: 3_600,
      },
      storageBytes: 250 * 1024 * 1024,
      aiSpentNanos: 2_500_000_000,
      compileSeconds: 900,
    });

    expect(meters.map((m) => m.id)).toEqual(["storage", "ai", "compile"]);
    expect(meters[0]?.percent).toBe(50);
    expect(meters[0]?.href).toBe("/settings/usage");
    expect(meters[1]?.percent).toBe(100);
    expect(meters[1]?.href).toBe("/settings/ai");
    expect(meters[2]?.percent).toBe(25);
    expect(meters[2]?.href).toBe("/settings/preferences?section=compile");
  });

  test("respects custom AI monthly cap when provided", () => {
    const meters = buildUsageMeters({
      limits: {
        storageBytes: 1024,
        aiNanos: 10_000_000_000,
        compileSeconds: 3_600,
      },
      storageBytes: 0,
      aiSpentNanos: 5_000_000_000,
      compileSeconds: 0,
    });

    expect(meters[1]?.percent).toBe(50);
    expect(meters[1]?.detail).toBe("$5.00 of $10.00");
  });
});
