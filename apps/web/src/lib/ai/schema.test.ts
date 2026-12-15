import { expect, test } from "bun:test";

import * as v from "valibot";

import { aiPreferencesSchema } from "./schema";

test("monthly caps accept any whole number of cents", () => {
  for (const monthlyCapDollars of [0, 0.07, 19.99, 25, 25.5, 10_000])
    expect(
      v.is(aiPreferencesSchema, { defaultModel: null, monthlyCapDollars }),
    ).toBe(true);
  for (const monthlyCapDollars of [0.001, 25.005, -1, 10_000.01])
    expect(
      v.is(aiPreferencesSchema, { defaultModel: null, monthlyCapDollars }),
    ).toBe(false);
});
