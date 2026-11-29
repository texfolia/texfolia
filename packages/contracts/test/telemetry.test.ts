import { expect, test } from "bun:test";

import { engineSchema, jobTimingSchema, unknownEngineTiming } from "../src";

test("accepts TeX Live engines, historical Tectonic, and unknown, nothing else", () => {
  for (const engine of [
    "pdflatex",
    "xelatex",
    "lualatex",
    "tectonic",
    "unknown",
  ] as const)
    expect(engineSchema.parse(engine)).toBe(engine);
  expect(engineSchema.safeParse("texlive").success).toBe(false);
});

test("rejects timeline instants that are not ISO 8601", () => {
  const timing = {
    ...unknownEngineTiming,
    plan: "free",
    attempt: 1,
    queueWaitMs: null,
    engineRequestMs: 0,
    publishMs: 0,
    backendMs: 0,
  };
  expect(
    jobTimingSchema.safeParse({
      ...timing,
      startedAt: new Date().toISOString(),
    }).success,
  ).toBe(true);
  expect(
    jobTimingSchema.safeParse({ ...timing, startedAt: "yesterday" }).success,
  ).toBe(false);
});
