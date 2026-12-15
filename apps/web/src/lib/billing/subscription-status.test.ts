import { describe, expect, test } from "bun:test";

import {
  entitledStatuses,
  isPaymentIssue,
  subscriptionStatusLabel,
} from "./subscription-status";

describe("subscriptionStatusLabel", () => {
  test("humanizes every Stripe status", () => {
    expect(subscriptionStatusLabel("active")).toBe("Active");
    expect(subscriptionStatusLabel("trialing")).toBe("Trial");
    expect(subscriptionStatusLabel("past_due")).toBe("Payment overdue");
    expect(subscriptionStatusLabel("unpaid")).toBe("Unpaid");
    expect(subscriptionStatusLabel("incomplete")).toBe(
      "Awaiting first payment",
    );
    expect(subscriptionStatusLabel("incomplete_expired")).toBe(
      "Checkout expired",
    );
    expect(subscriptionStatusLabel("paused")).toBe("Paused");
    expect(subscriptionStatusLabel("canceled")).toBe("Canceled");
  });

  test("never prints a raw status", () => {
    expect(subscriptionStatusLabel("some_new_status")).toBe("Some new status");
    expect(subscriptionStatusLabel(null)).toBe("Unknown");
  });
});

test("past_due keeps access and unpaid does not", () => {
  expect(entitledStatuses).toContain("past_due");
  expect(entitledStatuses).not.toContain("unpaid");
  expect(entitledStatuses).not.toContain("canceled");
  expect(isPaymentIssue("past_due")).toBe(true);
  expect(isPaymentIssue("unpaid")).toBe(true);
  expect(isPaymentIssue("active")).toBe(false);
});
