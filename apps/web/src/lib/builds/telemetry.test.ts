import { expect, test } from "bun:test";

import * as v from "valibot";

import { jobTimingSchema } from "~/lib/compile/telemetry-schema";

import { parseEngineTiming } from "../../server/builds/compiler";

const timing = {
  temperature: "cold",
  inputPrepMs: 1,
  compileMs: 2,
  outputMs: 3,
};

test("engine timing parses tectonic and falls back to unknown on invalid engine", () => {
  expect(
    parseEngineTiming(JSON.stringify({ ...timing, engine: "tectonic" })).engine,
  ).toBe("tectonic");
  expect(
    parseEngineTiming(JSON.stringify({ ...timing, engine: "unsupported" }))
      .engine,
  ).toBe("unknown");
});

test("job timing accepts tectonic and rejects unsupported engine names", () => {
  const base = {
    ...timing,
    plan: "free",
    attempt: 1,
    queueWaitMs: null,
    engineRequestMs: 0,
    publishMs: 0,
    backendMs: 0,
  };

  expect(
    v.safeParse(jobTimingSchema, { ...base, engine: "tectonic" }).success,
  ).toBe(true);
  expect(
    v.safeParse(jobTimingSchema, { ...base, engine: "unsupported" }).success,
  ).toBe(false);
});
