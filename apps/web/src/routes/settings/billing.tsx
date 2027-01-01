import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import * as v from "valibot";

import { LocalDate } from "#components/local-date.tsx";
import { Notice } from "#components/message.tsx";
import { OptionSelect } from "#components/option-select.tsx";
import { AddCredit } from "#components/settings/add-credit.tsx";
import { AutoRefill } from "#components/settings/auto-refill.tsx";
import { CurrentPlan } from "#components/settings/current-plan.tsx";
import { PlanOffer } from "#components/settings/plan-offer.tsx";
import {
  SettingsPage,
  SettingsRow,
  SettingsRows,
} from "#components/settings/settings-ui.tsx";
import { billingQuery } from "#lib/billing/billing.functions.ts";
import { billingIntervals, formatUsdFromNanos } from "#lib/billing/pricing.ts";

export const Route = createFileRoute("/settings/billing")({
  validateSearch: v.object({
    organizationId: v.optional(v.fallback(v.string(), "")),
    interval: v.optional(v.fallback(v.picklist(billingIntervals), "year")),
  }),
  loaderDeps: ({ search: { organizationId } }) => ({ organizationId }),
  loader: ({ context: { queryClient }, deps }) =>
    queryClient.ensureQueryData(billingQuery(deps.organizationId)),
  head: () => ({ meta: [{ title: "Billing | Texfolia" }] }),
  component: BillingPage,
});

function BillingPage() {
  const { organizationId, interval = "year" } = Route.useSearch();
  const navigate = Route.useNavigate();
  const billing = useSuspenseQuery(billingQuery(organizationId)).data;
  if (!billing)
    return (
      <SettingsPage
        title="Billing"
        description="Only workspace owners and admins can manage billing."
      >
        {null}
      </SettingsPage>
    );
  const { organization, organizations, stripeEnabled, credits } = billing;
  return (
    <SettingsPage
      title="Billing"
      actions={
        organizations.length > 1 && (
          <OptionSelect
            aria-label="Organization"
            options={organizations.map(({ id, name }) => ({
              value: id,
              label: name,
            }))}
            value={organization.id}
            onValueChange={(organizationId) =>
              navigate({ search: (search) => ({ ...search, organizationId }) })
            }
          />
        )
      }
    >
      {/* What is chosen here belongs to one organization. */}
      <div key={organization.id} className="flex flex-col gap-10">
        {!stripeEnabled ? (
          <Notice variant="info">Billing is not available here.</Notice>
        ) : billing.isSubscribed ? (
          <CurrentPlan billing={billing} />
        ) : (
          <PlanOffer billing={billing} initialInterval={interval} />
        )}

        <SettingsRows title="Prepaid credit">
          <SettingsRow title="Balance" detail="Pays for use beyond the plan">
            <span className="tabular-nums">${billing.balanceUsd}</span>
            {stripeEnabled && <AddCredit organizationId={organization.id} />}
          </SettingsRow>
          {stripeEnabled && (
            <AutoRefill
              organizationId={organization.id}
              saved={billing.autoRefill}
            />
          )}
        </SettingsRows>

        {credits.length > 0 && (
          <SettingsRows title="Credit history">
            {credits.map(({ id, label, amountNanos, createdAt }) => (
              <SettingsRow
                key={id}
                title={label}
                detail={<LocalDate value={createdAt} />}
              >
                <span className="tabular-nums">
                  {amountNanos < 0 && "−"}
                  {formatUsdFromNanos(Math.abs(amountNanos))}
                </span>
              </SettingsRow>
            ))}
          </SettingsRows>
        )}
      </div>
    </SettingsPage>
  );
}
