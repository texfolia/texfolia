import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { FormEvent, ReactNode } from "react";
import * as v from "valibot";

import {
  billingQuery,
  buyCredit,
  openStripe,
  saveAutoRefill,
  syncSeats,
} from "#lib/billing/billing.functions.ts";
import { topUpUsd } from "#lib/billing/pricing.ts";
import {
  scopeLinkClass,
  ScopeLinks,
  SettingsPage,
  SettingsSection,
} from "#lib/components/settings/settings-ui.tsx";
import * as Alert from "#lib/components/ui/alert.tsx";
import { Button } from "#lib/components/ui/button.tsx";
import * as Field from "#lib/components/ui/field.tsx";
import { Input } from "#lib/components/ui/input.tsx";
import { Switch } from "#lib/components/ui/switch.tsx";
import { requestErrorMessage } from "#lib/request-error.ts";

export const Route = createFileRoute("/_app/settings/billing")({
  validateSearch: v.object({
    organizationId: v.optional(v.fallback(v.string(), "")),
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ context: { queryClient }, deps }) =>
    queryClient.ensureQueryData(billingQuery(deps.organizationId)),
  head: () => ({ meta: [{ title: "Billing | Texfolia" }] }),
  component: BillingPage,
});

type Billing = NonNullable<
  Awaited<ReturnType<NonNullable<ReturnType<typeof billingQuery>["queryFn"]>>>
>;

/** What Stripe calls a subscription that never started or is over. */
const endedStatuses = ["canceled", "incomplete", "incomplete_expired"];

const goTo = (url: string) => window.location.assign(url);

function BillingPage() {
  const { organizationId } = Route.useSearch();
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
  // The forms start from the saved values of one organization.
  return <BillingDetails key={billing.organization.id} billing={billing} />;
}

function BillingDetails({ billing }: { billing: Billing }) {
  const { organization, organizations } = billing;
  const { id: organizationId, isPersonal, memberCount } = organization;
  const isSubscribed =
    billing.plan !== "free" && !endedStatuses.includes(billing.status);
  const queryClient = useQueryClient();
  const stripe = useMutation({
    mutationFn: (page: "checkout" | "portal") =>
      openStripe({ data: { organizationId, page } }),
    onSuccess: goTo,
  });
  const sync = useMutation({
    mutationFn: () => syncSeats({ data: organizationId }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["billing"] }),
  });
  const failure = stripe.error ?? sync.error;

  return (
    <SettingsPage
      title={`Billing — ${organization.name}`}
      description={`Manage ${
        isPersonal
          ? "personal workspace Pro subscription"
          : "organization Team seats"
      }, customer portal, prepaid credits, and auto-refill.`}
      actions={
        organizations.length > 1 && (
          <ScopeLinks label="Billing scope">
            {organizations.map(({ id, name }) => (
              <Link
                key={id}
                to="/settings/billing"
                search={{ organizationId: id }}
                className={scopeLinkClass}
                data-current={id === organizationId ? "" : undefined}
              >
                {name}
              </Link>
            ))}
          </ScopeLinks>
        )
      }
    >
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
        <Stat
          label="Current plan"
          value={
            <span className="capitalize">
              {isSubscribed ? billing.plan : "free"}
            </span>
          }
          detail={`Status: ${billing.status}${
            billing.cancelAtPeriodEnd ? " (cancels at period end)" : ""
          }`}
        />
        <Stat
          label={isPersonal ? "Seats" : "Team seats"}
          value={billing.seats}
          detail={
            isPersonal
              ? "Personal workspace"
              : `${memberCount} org ${memberCount === 1 ? "member" : "members"}`
          }
        />
        <Stat
          label="Prepaid balance"
          value={`$${billing.balanceUsd}`}
          detail="For use beyond the plan"
        />
      </div>

      {!billing.stripeEnabled ? (
        <Alert.Notice variant="info">
          Billing is not available here.
        </Alert.Notice>
      ) : (
        <>
          <SettingsSection title="Subscription">
            <div className="flex flex-wrap items-start gap-2">
              {!isSubscribed && (
                <Button
                  size="sm"
                  loading={stripe.isPending && stripe.variables === "checkout"}
                  onClick={() => stripe.mutate("checkout")}
                >
                  {isPersonal ? "Choose Pro" : "Choose Team"}
                </Button>
              )}
              {billing.isCustomer && (
                <Button
                  variant={isSubscribed ? "default" : "outline"}
                  size="sm"
                  loading={stripe.isPending && stripe.variables === "portal"}
                  onClick={() => stripe.mutate("portal")}
                >
                  {!isSubscribed
                    ? "View past invoices"
                    : billing.cancelAtPeriodEnd
                      ? "Resume subscription"
                      : "Manage subscription"}
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                render={<Link to="/pricing">Compare plans</Link>}
              />
              {isSubscribed && !isPersonal && (
                <Button
                  variant="outline"
                  size="sm"
                  loading={sync.isPending}
                  onClick={() => sync.mutate()}
                >
                  Sync Team seats
                </Button>
              )}
              <Alert.Message variant="error" className="basis-48">
                {failure &&
                  requestErrorMessage(
                    failure,
                    "Billing is unavailable. Try again.",
                  )}
              </Alert.Message>
            </div>
          </SettingsSection>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <CreditForm organizationId={organizationId} />
            <AutoRefillForm
              organizationId={organizationId}
              saved={billing.autoRefill}
            />
          </div>
        </>
      )}
    </SettingsPage>
  );
}

function Stat({
  label,
  value,
  detail,
}: {
  label: string;
  value: ReactNode;
  detail: string;
}) {
  return (
    <div className="border-border bg-card flex flex-col gap-1 rounded-xl border p-4 shadow-xs">
      <span className="text-muted-foreground text-xs">{label}</span>
      <span className="text-[1.375rem] font-semibold tracking-tight tabular-nums">
        {value}
      </span>
      <span className="text-muted-foreground text-xs">{detail}</span>
    </div>
  );
}

function SwitchField({
  label,
  name,
  defaultChecked,
}: {
  label: string;
  name: string;
  defaultChecked: boolean;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 text-[0.8125rem]">
      <span>{label}</span>
      <Switch
        name={name}
        value="on"
        defaultChecked={defaultChecked}
        aria-label={label}
      />
    </label>
  );
}

function CreditForm({ organizationId }: { organizationId: string }) {
  const buy = useMutation({
    mutationFn: (form: FormData) =>
      buyCredit({
        data: {
          organizationId,
          amountUsd: Number(form.get("amountUsd")),
          saveCard: form.has("saveCard"),
        },
      }),
    onSuccess: goTo,
  });
  return (
    <SettingsSection title="Add prepaid credit">
      <form
        className="flex flex-col gap-3.5"
        onSubmit={(event) => buy.mutate(formOf(event))}
      >
        <Field.Root>
          <Field.Label>Amount (USD)</Field.Label>
          <Input
            name="amountUsd"
            type="number"
            min={topUpUsd.min}
            max={topUpUsd.max}
            step="1"
            defaultValue="20"
            required
          />
        </Field.Root>
        <SwitchField
          label="Save card for auto-refill"
          name="saveCard"
          defaultChecked
        />
        <div className="flex items-start gap-3">
          <Button type="submit" size="sm" loading={buy.isPending}>
            Buy credit
          </Button>
          <Alert.Message variant="error">
            {buy.error &&
              requestErrorMessage(
                buy.error,
                "Could not start top-up checkout.",
              )}
          </Alert.Message>
        </div>
      </form>
    </SettingsSection>
  );
}

function AutoRefillForm({
  organizationId,
  saved,
}: {
  organizationId: string;
  saved: Billing["autoRefill"];
}) {
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: (form: FormData) =>
      saveAutoRefill({
        data: {
          organizationId,
          enabled: form.has("enabled"),
          thresholdUsd: Number(form.get("thresholdUsd")),
          amountUsd: Number(form.get("amountUsd")),
        },
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["billing"] }),
  });
  return (
    <SettingsSection title="Auto-refill">
      <form
        className="flex flex-col gap-3.5"
        onSubmit={(event) => save.mutate(formOf(event))}
      >
        <Alert.Notice variant="error">{saved.lastError}</Alert.Notice>
        <SwitchField
          label="Enable automatic top-ups"
          name="enabled"
          defaultChecked={saved.enabled}
        />
        <div className="grid grid-cols-2 gap-3">
          <Field.Root>
            <Field.Label>When below ($)</Field.Label>
            <Input
              name="thresholdUsd"
              type="number"
              min="1"
              required
              defaultValue={String(saved.thresholdUsd)}
            />
          </Field.Root>
          <Field.Root>
            <Field.Label>Refill ($)</Field.Label>
            <Input
              name="amountUsd"
              type="number"
              min={topUpUsd.min}
              required
              defaultValue={String(saved.amountUsd)}
            />
          </Field.Root>
        </div>
        <div className="flex items-start gap-3">
          <Button
            variant="outline"
            size="sm"
            type="submit"
            loading={save.isPending}
          >
            Save auto-refill
          </Button>
          <Alert.Message variant="error">
            {save.error &&
              requestErrorMessage(save.error, "Could not save auto-refill.")}
          </Alert.Message>
          <Alert.Message variant="success">
            {save.isSuccess && "Auto-refill settings saved."}
          </Alert.Message>
        </div>
      </form>
    </SettingsSection>
  );
}

function formOf(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  return new FormData(event.currentTarget);
}
