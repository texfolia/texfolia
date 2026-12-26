import { describe, expect, test } from "bun:test";

import { assertBillingScope } from "./stripe";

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
