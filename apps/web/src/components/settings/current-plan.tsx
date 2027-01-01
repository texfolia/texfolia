import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { ConfirmDialog } from "#components/confirm-dialog.tsx";
import { LocalDate } from "#components/local-date.tsx";
import { Message } from "#components/message.tsx";
import {
  SettingsRow,
  SettingsRows,
} from "#components/settings/settings-ui.tsx";
import { Button } from "#components/ui/button.tsx";
import {
  type Billing,
  changeInterval,
  openStripe,
  quoteAnnual,
  syncSeats,
} from "#lib/billing/billing.functions.ts";
import {
  annualSavingPercent,
  type BillingInterval,
  formatPrice,
  monthlyUsd,
  plans,
  priceUnit,
} from "#lib/billing/pricing.ts";
import { requestErrorMessage } from "#lib/request-error.ts";

const goTo = (url: string) => window.location.assign(url);

/** How the plan of a workspace renews, and ways to change that. */
export function CurrentPlan({ billing }: { billing: Billing }) {
  const { isEntitled, isEnding, becomesMonthly, seats } = billing;
  const { id: organizationId, isPersonal, memberCount } = billing.organization;
  const planId = isPersonal ? "pro" : "team";
  const plan = plans[planId];
  const isAnnual = billing.interval === "year";
  const [asking, setAsking] = useState<BillingInterval>();
  const queryClient = useQueryClient();
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ["billing"] });

  const portal = useMutation({
    mutationFn: () => openStripe({ data: { page: "portal", organizationId } }),
    onSuccess: goTo,
  });
  const sync = useMutation({
    mutationFn: () => syncSeats({ data: organizationId }),
    onSuccess: refresh,
  });
  const quote = useMutation({
    mutationFn: () => quoteAnnual({ data: organizationId }),
    onSuccess: () => setAsking("year"),
  });
  const change = useMutation({
    mutationFn: (interval: BillingInterval) =>
      changeInterval({ data: { organizationId, interval } }),
    onSuccess: ({ payUrl }) => (payUrl ? goTo(payUrl) : refresh()),
  });
  const failure = portal.error ?? sync.error ?? quote.error ?? change.error;

  const price = (interval: BillingInterval) =>
    formatPrice(monthlyUsd(planId, interval)) +
    priceUnit(planId) +
    (interval === "year" ? ", billed annually" : "");
  const periodEnd = billing.periodEnd && (
    <LocalDate value={billing.periodEnd} />
  );

  return (
    <SettingsRows title="Plan">
      <SettingsRow
        title={plan.name}
        detail={
          !isEntitled ? (
            <span className="text-destructive">
              Payment failed. Update your card to keep {plan.name}.
            </span>
          ) : (
            <>
              {price(billing.interval)}
              {periodEnd && (
                <>
                  , {isEnding ? "ends" : "renews"} on {periodEnd}
                </>
              )}
            </>
          )
        }
      >
        {billing.isCustomer && (
          <Button
            variant={isEntitled && !isEnding ? "outline" : "default"}
            loading={portal.isPending}
            onClick={() => portal.mutate()}
          >
            {isEnding && isEntitled
              ? "Resume subscription"
              : "Manage subscription"}
          </Button>
        )}
      </SettingsRow>

      {isEntitled && !isEnding && (
        <SettingsRow
          title={isAnnual ? "Billed annually" : "Billed monthly"}
          detail={
            !isAnnual ? (
              `Save ${annualSavingPercent}% with annual`
            ) : becomesMonthly ? (
              <>
                Switches to monthly on {periodEnd}. To cancel instead, keep
                annual first.
              </>
            ) : undefined
          }
        >
          {isAnnual ? (
            <Button
              variant="outline"
              loading={change.isPending}
              onClick={() =>
                becomesMonthly ? change.mutate("year") : setAsking("month")
              }
            >
              {becomesMonthly ? "Keep annual" : "Switch to monthly"}
            </Button>
          ) : (
            <Button
              variant="outline"
              loading={quote.isPending || change.isPending}
              onClick={() => quote.mutate()}
            >
              Switch to annual
            </Button>
          )}
        </SettingsRow>
      )}

      {!isPersonal && (
        <SettingsRow
          title={`${seats} ${seats === 1 ? "seat" : "seats"}`}
          detail={`${memberCount} ${memberCount === 1 ? "member" : "members"}`}
        >
          <Button
            variant="outline"
            loading={sync.isPending}
            onClick={() => sync.mutate()}
          >
            Sync seats
          </Button>
        </SettingsRow>
      )}

      {failure && (
        <Message variant="error" className="py-3">
          {requestErrorMessage(failure, "Billing is unavailable. Try again.")}
        </Message>
      )}

      <ConfirmDialog
        open={asking === "year"}
        onOpenChange={(open) => !open && setAsking(undefined)}
        title="Switch to annual?"
        description={`You pay ${formatPrice((quote.data ?? 0) / 100)} now for a year, with tax and less the unused part of this month. ${plan.name} then renews at ${price("year")}. Cancelled plans are not refunded.`}
        action="Pay and switch"
        variant="default"
        onConfirm={() => change.mutate("year")}
      />
      <ConfirmDialog
        open={asking === "month"}
        onOpenChange={(open) => !open && setAsking(undefined)}
        title="Switch to monthly?"
        description={
          <>
            Your annual plan stays until {periodEnd}. It then renews at{" "}
            {price("month")}.
          </>
        }
        action="Switch to monthly"
        variant="default"
        onConfirm={() => change.mutate("month")}
      />
    </SettingsRows>
  );
}
