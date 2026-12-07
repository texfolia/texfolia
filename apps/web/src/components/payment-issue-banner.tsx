import { Link } from "@tanstack/react-router";
import { Button } from "@texfolia/ui/components/button";
import { useState } from "react";

import { authClient } from "#/features/auth/auth-client";
import type { PaymentIssueStatus } from "#/lib/billing/subscription-status";

export type PaymentIssue = {
  /** The organization that pays, or null for the user's own Pro plan. */
  organizationId: string | null;
  organizationName: string | null;
  status: PaymentIssueStatus;
};

function message({ organizationName, status }: PaymentIssue) {
  if (organizationName)
    return status === "past_due"
      ? `The last payment for ${organizationName}'s Team plan failed. Members keep Team access while Stripe retries the card. Update the payment method to avoid losing it.`
      : `${organizationName}'s Team plan is unpaid. Members have lost Team compiles and the assistant in its projects. Update the payment method to pay the open invoice.`;
  return status === "past_due"
    ? "Your last Pro payment failed. You keep Pro while Stripe retries the card. Update your payment method to avoid losing it."
    : "Your Pro plan is unpaid, so Pro compiles and the assistant are off. Update your payment method to pay the open invoice.";
}

/**
 * Tells the payer that a payment failed and opens the Stripe customer portal
 * to update the card. Shown only to people who can manage that billing.
 */
export function PaymentIssueBanner({
  issue,
  settingsLink = true,
}: {
  issue: PaymentIssue;
  /** Links to the payer's billing settings; off on that page itself. */
  settingsLink?: boolean;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const unpaid = issue.status === "unpaid";

  async function openPortal() {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const result = await authClient.subscription.billingPortal({
        ...(issue.organizationId
          ? {
              customerType: "organization" as const,
              referenceId: issue.organizationId,
            }
          : { customerType: "user" as const }),
        returnUrl: window.location.href,
      });
      if (result.error)
        throw new Error(
          result.error.message || "We couldn't open billing. Please try again.",
        );
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "We couldn't open billing. Please try again.",
      );
      setPending(false);
    }
  }

  return (
    <section
      aria-label={unpaid ? "Unpaid subscription" : "Payment failed"}
      className={`flex flex-col gap-3 rounded-lg border px-4 py-3 text-sm sm:flex-row sm:items-center ${
        unpaid
          ? "border-destructive/40 bg-destructive/10"
          : "border-warning/40 bg-warning/10"
      }`}
    >
      <div className="flex-1 leading-6">
        <p>{message(issue)}</p>
        <p role="alert" className="text-destructive empty:sr-only">
          {error}
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-4">
        {settingsLink && (
          <Link
            to="/settings/billing"
            search={
              issue.organizationId
                ? { organizationId: issue.organizationId }
                : {}
            }
            className="underline underline-offset-4"
          >
            Billing settings
          </Link>
        )}
        <Button size="sm" disabled={pending} onClick={() => void openPortal()}>
          {pending ? "Opening billing…" : "Update payment method"}
        </Button>
      </div>
    </section>
  );
}
