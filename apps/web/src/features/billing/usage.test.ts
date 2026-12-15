import { expect, test } from "bun:test";

import { plans } from "~/features/billing/plans";

import { aiPrice } from "./prepaid-pricing";
import { BillingError, nanoDollars } from "./usage";

test("AI is charged at the gateway cost times the markup, rounded up", () => {
  expect(aiPrice(10_000_000n)).toBe(12_000_000n);
  expect(aiPrice(0n)).toBe(0n);
  expect(aiPrice(1n)).toBe(2n);
});

test("a dollar is a billion nanodollars", () => {
  expect(nanoDollars).toBe(1_000_000_000);
});

test("billing errors carry an HTTP status", () => {
  const error = new BillingError("Upgrade", 403);

  expect(error).toBeInstanceOf(Error);
  expect(error.status).toBe(403);
  expect(error.message).toBe("Upgrade");
});

test("public plan data has no price IDs", () => {
  for (const plan of Object.values(plans))
    expect(plan).not.toHaveProperty("priceId");

  expect(plans.pro.monthlyUsd).toBe(15);
  expect(plans.team.monthlyUsd).toBe(20);
});
