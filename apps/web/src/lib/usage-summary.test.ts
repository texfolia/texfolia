import { describe, expect, test } from "bun:test";

import { buildUsageMeters } from "./usage-summary.ts";

describe("usage summary helpers", () => {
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

    expect(meters.map(({ id, percent, href }) => [id, percent, href])).toEqual([
      ["ai", 100, "/settings/usage?meter=ai"],
      ["compile", 25, "/settings/usage?meter=compile"],
      ["storage", 50, "/settings/usage?meter=storage"],
    ]);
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

    expect(meters[0]?.percent).toBe(50);
    expect(meters[0]?.detail).toBe("$5.00 of $10.00");
  });
});
