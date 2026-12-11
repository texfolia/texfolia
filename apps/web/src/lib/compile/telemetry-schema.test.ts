import { expect, test } from "bun:test";

import * as v from "valibot";

import {
  engineSchema,
  jobTimingSchema,
  unknownEngineTiming,
} from "./telemetry-schema";

test("accepts TeX Live engines, historical Tectonic, and unknown, nothing else", () => {
  for (const engine of [
    "pdflatex",
    "xelatex",
    "lualatex",
    "tectonic",
    "unknown",
  ] as const)
    expect(v.parse(engineSchema, engine)).toBe(engine);

  expect(v.safeParse(engineSchema, "texlive").success).toBe(false);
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
    v.safeParse(jobTimingSchema, {
      ...timing,
      startedAt: new Date().toISOString(),
    }).success,
  ).toBe(true);
  expect(
    v.safeParse(jobTimingSchema, { ...timing, startedAt: "yesterday" }).success,
  ).toBe(false);
});
