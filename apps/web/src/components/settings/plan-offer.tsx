import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { IntervalControl } from "#components/interval-control.tsx";
import { Message } from "#components/message.tsx";
import {
  SettingsRow,
  SettingsRows,
} from "#components/settings/settings-ui.tsx";
import { Button } from "#components/ui/button.tsx";
import { type Billing, openStripe } from "#lib/billing/billing.functions.ts";
import {
  type BillingInterval,
  formatCompileDuration,
  formatPrice,
  formatStorageBytes,
  includedUsage,
  nanosPerUsd,
  plans,
} from "#lib/billing/pricing.ts";
import { requestErrorMessage } from "#lib/request-error.ts";

/** The plan a workspace can buy, for a month or a year at a time. */
export function PlanOffer({
  billing,
  initialInterval,
}: {
  billing: Billing;
  initialInterval: BillingInterval;
}) {
  const { id: organizationId, isPersonal, memberCount } = billing.organization;
  const planId = isPersonal ? "pro" : "team";
  const { name, usd, perMember } = plans[planId];
  const seats = perMember ? memberCount : 1;
  const included = includedUsage(planId, seats);
  const [interval, chooseInterval] = useState(initialInterval);
  const open = useMutation({
    mutationFn: (page: "checkout" | "portal") =>
      openStripe({
        data:
          page === "checkout"
            ? { page, organizationId, interval }
            : { page, organizationId },
      }),
    onSuccess: (url) => window.location.assign(url),
  });

  return (
    <div className="flex flex-col gap-6">
      <SettingsRows title="Plan">
        <SettingsRow title="Current plan">
          Free
          {billing.isCustomer && (
            <Button
              variant="outline"
              loading={open.isPending && open.variables === "portal"}
              onClick={() => open.mutate("portal")}
            >
              View past invoices
            </Button>
          )}
        </SettingsRow>
      </SettingsRows>

      <div className="rounded-2xl border p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div>
            <h3 className="text-base font-medium">{name}</h3>
            <p className="mt-2 text-4xl font-medium tracking-[-0.04em] tabular-nums">
              {formatPrice(usd[interval] * seats)}
              <span className="text-muted-foreground ml-1.5 text-base font-normal tracking-normal">
                a {interval}
              </span>
            </p>
            <p className="text-muted-foreground mt-2 text-sm tabular-nums">
              {!perMember
                ? "Before tax"
                : memberCount === 1
                  ? `${formatPrice(usd[interval])} per member, before tax`
                  : `${memberCount} members at ${formatPrice(usd[interval])} each, before tax`}
            </p>
          </div>
          <IntervalControl value={interval} onValueChange={chooseInterval} />
        </div>

        <dl className="mt-6 grid gap-4 border-y py-4 text-sm sm:grid-cols-3">
          {[
            ["Storage", formatStorageBytes(included.storageBytes)],
            [
              "Compile time a month",
              formatCompileDuration(included.compileSeconds),
            ],
            ["AI credit a month", formatPrice(included.aiNanos / nanosPerUsd)],
          ].map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4 sm:block">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="font-medium sm:mt-1">{value}</dd>
            </div>
          ))}
        </dl>

        <p className="text-muted-foreground mt-4 text-sm text-pretty">
          Renews each {interval} until you cancel. Cancelled plans are not
          refunded. You keep access until the {interval} ends.
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <Button
            loading={open.isPending && open.variables === "checkout"}
            onClick={() => open.mutate("checkout")}
          >
            Upgrade to {name}
          </Button>
          <Button variant="ghost" render={<Link to="/pricing" />}>
            Compare plans
          </Button>
          <Message variant="error" className="basis-48">
            {open.error &&
              requestErrorMessage(
                open.error,
                "Billing is unavailable. Try again.",
              )}
          </Message>
        </div>
      </div>
    </div>
  );
}
