import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { ConfirmDialog } from "#components/confirm-dialog.tsx";
import { IntervalControl } from "#components/interval-control.tsx";
import { LocalDate } from "#components/local-date.tsx";
import { Message } from "#components/message.tsx";
import { SettingsSection } from "#components/settings/settings-ui.tsx";
import { Button } from "#components/ui/button.tsx";
import {
  type Billing,
  changeInterval,
  openStripe,
  quoteAnnual,
  syncSeats,
} from "#lib/billing/billing.functions.ts";
import {
  type BillingInterval,
  formatPrice,
  plans,
} from "#lib/billing/pricing.ts";
import { requestErrorMessage } from "#lib/request-error.ts";

const goTo = (url: string) => window.location.assign(url);

/** Buys a plan, or shows how the current one renews and changes it. */
export function PlanSection({
  billing,
  initialInterval,
}: {
  billing: Billing;
  initialInterval: BillingInterval;
}) {
  const { isSubscribed, organization } = billing;
  const { id: organizationId, isPersonal, memberCount } = organization;
  const plan = plans[isPersonal ? "pro" : "team"];
  const [interval, chooseInterval] = useState(initialInterval);
  const [asking, setAsking] = useState<BillingInterval>();
  const queryClient = useQueryClient();
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ["billing"] });

  const checkout = useMutation({
    mutationFn: () =>
      openStripe({ data: { page: "checkout", organizationId, interval } }),
    onSuccess: goTo,
  });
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
  const failure =
    checkout.error ?? portal.error ?? sync.error ?? quote.error ?? change.error;

  const perMember = plan.perMember ? " per member" : "";
  const price = (interval: BillingInterval) =>
    `${formatPrice(plan.usd[interval])}${perMember} a ${interval}`;
  const periodEnd = billing.periodEnd && (
    <LocalDate value={billing.periodEnd} />
  );
  const isActive = isSubscribed && billing.isEntitled;
  const canSwitch = isActive && !billing.isEnding;

  return (
    <SettingsSection title="Subscription">
      <div className="flex flex-col gap-4">
        {!isSubscribed ? (
          <>
            <IntervalControl value={interval} onValueChange={chooseInterval} />
            <div className="flex flex-col gap-1 text-sm">
              <p>
                {plan.name} is {price(interval)}
                {plan.perMember && memberCount > 1 && (
                  <>
                    , so {formatPrice(plan.usd[interval] * memberCount)} for
                    your {memberCount} members
                  </>
                )}
                , before tax.
              </p>
              <p className="text-muted-foreground text-xs/relaxed">
                It renews each {interval} until you cancel. Cancelled plans are
                not refunded. You keep access until the {interval} ends.
              </p>
            </div>
          </>
        ) : (
          isActive && (
            <p className="text-sm">
              Billed {billing.interval === "year" ? "annually" : "monthly"},{" "}
              {price(billing.interval)}.{" "}
              {periodEnd &&
                (billing.isEnding ? (
                  <>Ends on {periodEnd}.</>
                ) : billing.becomesMonthly ? (
                  <>
                    Switches to {price("month")} on {periodEnd}. To cancel
                    instead, keep annual first.
                  </>
                ) : (
                  <>Renews on {periodEnd}.</>
                ))}
            </p>
          )
        )}

        <div className="flex flex-wrap items-start gap-2">
          {!isSubscribed && (
            <Button
              loading={checkout.isPending}
              onClick={() => checkout.mutate()}
            >
              Choose {plan.name}
            </Button>
          )}
          {billing.isCustomer && (
            <Button
              variant={isSubscribed ? "default" : "outline"}
              loading={portal.isPending}
              onClick={() => portal.mutate()}
            >
              {!isSubscribed
                ? "View past invoices"
                : billing.isEnding
                  ? "Resume subscription"
                  : "Manage subscription"}
            </Button>
          )}
          {canSwitch && billing.interval === "month" && (
            <Button
              variant="outline"
              loading={quote.isPending || change.isPending}
              onClick={() => quote.mutate()}
            >
              Switch to annual
            </Button>
          )}
          {canSwitch && billing.interval === "year" && (
            <Button
              variant="outline"
              loading={change.isPending}
              onClick={() =>
                billing.becomesMonthly
                  ? change.mutate("year")
                  : setAsking("month")
              }
            >
              {billing.becomesMonthly ? "Keep annual" : "Switch to monthly"}
            </Button>
          )}
          <Button
            variant="outline"
            render={<Link to="/pricing">Compare plans</Link>}
          />
          {isSubscribed && !isPersonal && (
            <Button
              variant="outline"
              loading={sync.isPending}
              onClick={() => sync.mutate()}
            >
              Sync Team seats
            </Button>
          )}
          <Message variant="error" className="basis-48">
            {failure &&
              requestErrorMessage(
                failure,
                "Billing is unavailable. Try again.",
              )}
          </Message>
        </div>
      </div>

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
    </SettingsSection>
  );
}
