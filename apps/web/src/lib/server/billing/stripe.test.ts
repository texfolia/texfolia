import { describe, expect, test } from "bun:test";

import { plans } from "#lib/billing/pricing.ts";

import { assertBillingScope, assertPlanPrice } from "./stripe";

describe("Stripe's plan prices", () => {
  const price = {
    active: true,
    currency: "usd",
    unit_amount: plans.pro.monthlyUsd * 100,
    recurring: { interval: "month", interval_count: 1 },
  };
  const stripeWith = (change: object) =>
    ({
      prices: { retrieve: async () => ({ ...price, ...change }) },
    }) as unknown as Parameters<typeof assertPlanPrice>[0];

  test("have to be the plan's own", async () => {
    await assertPlanPrice(stripeWith({}), "pro", "price_pro");
    for (const change of [
      { unit_amount: price.unit_amount + 1 },
      { currency: "eur" },
      { active: false },
      { recurring: { interval: "year", interval_count: 1 } },
      { recurring: null },
    ])
      await expect(
        assertPlanPrice(stripeWith(change), "pro", "price_pro"),
      ).rejects.toThrow("STRIPE_PRO_PRICE_ID is not a price of");
  });

  test("have to be set", async () => {
    await expect(assertPlanPrice(stripeWith({}), "team")).rejects.toThrow(
      "STRIPE_TEAM_PRICE_ID is not set",
    );
  });
});

describe("organization billing scope rules", () => {
  test("enforces monthly organization-scoped Pro and Team plans", () => {
    expect(() =>
      assertBillingScope({
        path: "/subscription/upgrade",
        body: { plan: "pro", customerType: "organization" },
      }),
    ).not.toThrow();
    expect(() =>
      assertBillingScope({
        path: "/subscription/upgrade",
        body: { plan: "team", customerType: "organization" },
      }),
    ).not.toThrow();
    expect(() =>
      assertBillingScope({
        path: "/subscription/upgrade",
        body: { plan: "pro", customerType: "user" },
      }),
    ).toThrow();
    expect(() =>
      assertBillingScope({
        path: "/subscription/upgrade",
        body: { plan: "team", customerType: "user" },
      }),
    ).toThrow();
    expect(() =>
      assertBillingScope({
        path: "/subscription/upgrade",
        body: { plan: "pro", customerType: "organization", seats: 2 },
      }),
    ).toThrow();
    expect(() =>
      assertBillingScope({
        path: "/subscription/upgrade",
        body: { plan: "pro", customerType: "organization", annual: true },
      }),
    ).toThrow();
  });
});
