import { revalidate, useSearchParams } from "@solidjs/router";
import { useHead } from "@solidjs/web";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { createMemo, createSignal, For, Show } from "solid-js";

import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { plans } from "#/features/billing/plans";
import {
  isPaymentIssue,
  subscriptionStatusLabel,
} from "#/features/billing/subscription-status";
import { loadBilling, saveOrganizationCap } from "#/features/settings/billing";
import { PrepaidBilling } from "#/features/settings/prepaid-billing";
import { SettingsFrame } from "#/features/settings/settings-frame";
import { authClient } from "#/lib/auth/client";

const usd = (amount: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    amount,
  );

export default function Billing() {
  useHead({ tag: "title", props: { children: "Billing | Texfolia" } });
  const [search] = useSearchParams();
  const topUpParam = () => {
    const raw =
      typeof search.topUp === "string"
        ? search.topUp
        : typeof search.topUpId === "string"
          ? search.topUpId
          : null;
    return raw;
  };
  const details = createMemo(() =>
    loadBilling(
      typeof search.organizationId === "string" ? search.organizationId : null,
      topUpParam(),
    ),
  );
  const [pending, setPending] = createSignal(false);
  const [error, setError] = createSignal("");
  const [notice, setNotice] = createSignal("");

  async function createOrganization(name: string) {
    if (pending() || !name.trim()) return;
    setPending(true);
    setError("");
    setNotice("");
    try {
      const result = await authClient.organization.create({
        name: name.trim(),
        slug: `team-${crypto.randomUUID()}`,
        keepCurrentActiveOrganization: true,
      });
      if (result.error || !result.data) {
        setError(result.error?.message ?? "Could not create the organization.");
        return;
      }
      window.location.assign(
        `/settings/billing?${new URLSearchParams({ organizationId: result.data.id })}`,
      );
    } catch {
      setError("Could not create the organization.");
    } finally {
      setPending(false);
    }
  }

  async function openBilling(action: "checkout" | "portal") {
    const billing = details();
    if (
      !billing?.canManage ||
      pending() ||
      (search.plan === "team" && !billing.selected)
    )
      return;
    const organizationId = billing.selected?.id;
    const scope = organizationId
      ? { customerType: "organization" as const, referenceId: organizationId }
      : { customerType: "user" as const };
    const returnUrl = organizationId
      ? `/settings/billing?${new URLSearchParams({ organizationId })}`
      : "/settings/billing";
    setPending(true);
    setError("");
    setNotice("");
    try {
      const result =
        action === "checkout"
          ? await authClient.subscription.upgrade({
              ...scope,
              plan: organizationId ? "team" : "pro",
              returnUrl,
              successUrl: returnUrl,
              cancelUrl: returnUrl,
            })
          : await authClient.subscription.billingPortal({
              ...scope,
              returnUrl,
            });
      if (result.error)
        setError(result.error.message ?? "Billing is unavailable.");
    } catch {
      setError("Could not open billing. Try again.");
    } finally {
      setPending(false);
    }
  }

  async function updateCap(organizationId: string, dollars: number) {
    if (pending()) return;
    setPending(true);
    setError("");
    setNotice("");
    try {
      await saveOrganizationCap(organizationId, dollars);
      await revalidate(loadBilling.key);
      setNotice("Organization AI spend cap saved.");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not save the AI spend cap.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <SettingsFrame>
      <h1 class="text-3xl font-semibold">Billing</h1>
      <Show
        when={details()}
        fallback={<p class="mt-4">Billing details are unavailable.</p>}
      >
        {(billing) => (
          <>
            <nav
              aria-label="Billing accounts"
              class="mt-5 flex flex-wrap gap-4 text-sm"
            >
              <a class="underline" href="/settings/billing">
                Personal billing
              </a>
              <For each={billing().organizations}>
                {(organization) => (
                  <a
                    class="underline"
                    href={`/settings/billing?${new URLSearchParams({ organizationId: organization.id })}`}
                  >
                    {organization.name}
                  </a>
                )}
              </For>
              <a class="underline" href="/settings/billing?plan=team">
                New organization
              </a>
            </nav>
            <Show
              when={
                billing().canManage &&
                billing().subscriptions[0] &&
                isPaymentIssue(billing().subscriptions[0]!.status)
              }
            >
              <p
                role="alert"
                class="border-border bg-background text-foreground mt-4 rounded-lg border p-4 text-sm"
              >
                {billing().selected?.name
                  ? `Payment issue for ${billing().selected?.name}. `
                  : "Payment issue on your personal subscription. "}
                Update your payment method in the billing portal to keep paid
                features active.
              </p>
            </Show>
            <Show
              when={
                billing().prepaid &&
                !(search.plan === "team" && !billing().selected)
              }
            >
              <PrepaidBilling
                billing={billing().prepaid!}
                organizationId={billing().selected?.id}
                refresh={async () => {
                  revalidate(loadBilling.key);
                }}
              />
            </Show>
            <section class="border-border bg-background text-foreground mt-6 grid gap-4 rounded-lg border p-5">
              <h2 class="text-lg font-semibold">
                {billing().selected?.name ?? "Personal plan"}
              </h2>
              <Show
                when={billing().canManage}
                fallback={
                  <p>Only an organization owner or admin can manage billing.</p>
                }
              >
                <Show
                  when={search.plan === "team" && !billing().selected}
                  fallback={
                    <Show
                      when={billing().subscriptions[0]}
                      fallback={
                        <>
                          <p>
                            {billing().selected
                              ? `Team costs $${plans.team.monthlyUsd} per seat per month.`
                              : `Pro costs $${plans.pro.monthlyUsd} per month.`}
                          </p>
                          <Button
                            variant="outline"
                            class="primary justify-self-start"
                            disabled={pending()}
                            onClick={() => openBilling("checkout")}
                          >
                            {billing().selected ? "Choose Team" : "Choose Pro"}
                          </Button>
                        </>
                      }
                    >
                      {(subscription) => (
                        <>
                          <p>
                            {subscription().plan === "team" ? "Team" : "Pro"} ·{" "}
                            {subscriptionStatusLabel(subscription().status)}
                          </p>
                          <Show when={subscription().cancelAtPeriodEnd}>
                            <p>Cancels at the end of the billing period.</p>
                          </Show>
                          <Button
                            variant="outline"
                            class="primary justify-self-start"
                            disabled={pending()}
                            onClick={() => openBilling("portal")}
                          >
                            Manage subscription and invoices
                          </Button>
                        </>
                      )}
                    </Show>
                  }
                >
                  <form
                    class="grid gap-3"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void createOrganization(
                        String(
                          new FormData(event.currentTarget).get("name") ?? "",
                        ),
                      );
                    }}
                  >
                    <p>Create your organization, then choose its Team plan.</p>
                    <Field class="grid gap-1">
                      <FieldLabel>Organization name</FieldLabel>
                      <Input
                        class="input"
                        name="name"
                        maxlength={100}
                        required
                      />
                    </Field>
                    <Button
                      variant="outline"
                      class="primary justify-self-start"
                      type="submit"
                      disabled={pending()}
                    >
                      Create organization
                    </Button>
                  </form>
                </Show>
              </Show>
              <Show when={error()}>
                {(message) => <p role="alert">{message()}</p>}
              </Show>
              <Show when={notice()}>
                {(message) => <p role="status">{message()}</p>}
              </Show>
              <p class="text-sm">
                <a class="underline" href="/pricing">
                  Compare plans
                </a>
                {" · "}
                <a
                  class="underline"
                  href={
                    billing().selected && billing().canManage
                      ? `/settings/usage?${new URLSearchParams({ organizationId: billing().selected!.id })}`
                      : "/settings/usage"
                  }
                >
                  View usage &amp; cost charts
                </a>
              </p>
            </section>
            <Show when={billing().selected && billing().ai}>
              <section class="border-border bg-background text-foreground mt-6 grid gap-4 rounded-lg border p-5">
                <h2 class="text-lg font-semibold">AI usage</h2>
                <p class="text-sm">
                  Members have used {usd(billing().ai!.spentDollars)} this month
                  (UTC), with {usd(billing().ai!.reservedDollars)} reserved for
                  running requests.
                </p>
                <form
                  class="grid gap-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const value = Number(
                      new FormData(event.currentTarget).get("cap"),
                    );
                    void updateCap(billing().selected!.id, value);
                  }}
                >
                  <Field class="grid gap-1">
                    <FieldLabel>
                      Organization monthly AI spend cap (USD)
                    </FieldLabel>
                    <Input
                      class="input"
                      name="cap"
                      type="number"
                      min={0}
                      max={10000}
                      step="0.01"
                      defaultValue={String(billing().ai!.monthlyCapDollars)}
                      required
                    />
                  </Field>
                  <Button
                    variant="outline"
                    class="secondary justify-self-start"
                    type="submit"
                    disabled={pending()}
                  >
                    Save cap
                  </Button>
                </form>
              </section>
            </Show>
          </>
        )}
      </Show>
    </SettingsFrame>
  );
}
