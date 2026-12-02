/**
 * Stripe subscription statuses that still grant the plan. `past_due` keeps
 * access while Stripe retries the payment; it ends when Stripe marks the
 * subscription `unpaid` or cancels it.
 */
export const entitledStatuses = ["active", "trialing", "past_due"] as const;

/** Statuses where the payer must update the payment method. */
export const paymentIssueStatuses = ["past_due", "unpaid"] as const;

export type PaymentIssueStatus = (typeof paymentIssueStatuses)[number];

export function isPaymentIssue(
  status: string | null | undefined,
): status is PaymentIssueStatus {
  return (
    paymentIssueStatuses as readonly (string | null | undefined)[]
  ).includes(status);
}

const labels: Record<string, string> = {
  active: "Active",
  trialing: "Trial",
  past_due: "Payment overdue",
  unpaid: "Unpaid",
  incomplete: "Awaiting first payment",
  incomplete_expired: "Checkout expired",
  paused: "Paused",
  canceled: "Canceled",
};

/** A Stripe subscription status in words people read. */
export function subscriptionStatusLabel(status: string | null | undefined) {
  if (!status) return "Unknown";
  return (
    labels[status] ??
    status.charAt(0).toUpperCase() + status.slice(1).replaceAll("_", " ")
  );
}
