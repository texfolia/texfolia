import { describe, expect, test } from "bun:test";

import type Stripe from "stripe";

import { billingIntervals, plans } from "#lib/billing/pricing.ts";

import { requirePlanPrice } from "./stripe";

describe("Stripe's plan prices", () => {
  const settings = {
    STRIPE_PRO_PRICE_ID: "price_month",
    STRIPE_PRO_ANNUAL_PRICE_ID: "price_year",
  };
  const stripeWith = (price: object) =>
    ({ prices: { retrieve: async () => price } }) as unknown as Stripe;

  for (const interval of billingIntervals)
    test(`have to be the plan's own (${interval})`, async () => {
      const price = {
        active: true,
        currency: "usd",
        unit_amount: plans.pro.usd[interval] * 100,
        recurring: { interval, interval_count: 1 },
      };
      const require = (change: object) =>
        requirePlanPrice(
          stripeWith({ ...price, ...change }),
          settings,
          "pro",
          interval,
        );
      expect(await require({})).toBe(`price_${interval}`);
      const other = interval === "month" ? "year" : "month";
      for (const change of [
        { unit_amount: price.unit_amount + 1 },
        { currency: "eur" },
        { active: false },
        { recurring: { interval: other, interval_count: 1 } },
        { recurring: { interval, interval_count: 3 } },
        { recurring: null },
      ])
        await expect(require(change)).rejects.toThrow("is not a price of");
    });

  test("have to be set", async () => {
    await expect(
      requirePlanPrice(stripeWith({}), settings, "team", "year"),
    ).rejects.toThrow("STRIPE_TEAM_ANNUAL_PRICE_ID is not set");
  });
});
