import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@ui-sdk/solid/collapsible";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Switch, SwitchThumb } from "@ui-sdk/solid/switch";
import { createSignal, For, Show } from "solid-js";

import { Button } from "~/components/ui/button";
import { NumberField } from "~/components/ui/number-field";
import {
  createPrepaidCheckout,
  type PrepaidOverview,
  setPrepaidAutoRefill,
} from "~/data/billing-settings";

import styles from "./settings.module.css";

const meterNames = { storage: "Storage", compile: "Compilation", ai: "AI" };

export function PrepaidBilling(props: {
  billing: NonNullable<PrepaidOverview>;
  organizationId?: string;
  refresh: () => Promise<unknown>;
}) {
  const money = () =>
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: props.billing.currency,
    });
  const preciseMoney = () =>
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: props.billing.currency,
      maximumFractionDigits: 9,
    });
  const units = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 6 });

  const [pending, setPending] = createSignal(false);
  const [error, setError] = createSignal("");
  const [notice, setNotice] = createSignal("");
  let checkout: {
    id: string;
    amountCents: number;
    savePaymentMethod: boolean;
  } | null = null;
  let inFlight = false;

  const enabled = () => props.billing.refillThresholdCents !== null;

  async function run(action: () => Promise<void>) {
    if (inFlight) return;
    inFlight = true;
    setPending(true);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Billing could not be updated. Try again.",
      );
    } finally {
      setPending(false);
      inFlight = false;
    }
  }

  return (
    <section class={styles.panel} aria-labelledby="prepaid-heading">
      <div>
        <h2 id="prepaid-heading">Usage and prepaid credit</h2>
        <p class="mt-2 text-sm">
          {money().format(props.billing.available)} available for overages
          across all three meters. Allowances reset{" "}
          {new Date(props.billing.resetsAt).toLocaleDateString("en-US", {
            timeZone: "UTC",
            dateStyle: "long",
          })}{" "}
          (UTC).
        </p>
      </div>
      <Show when={props.billing.topUpStatus === "pending"}>
        <div class="flex items-center gap-3 text-sm">
          <p role="status">Waiting for Stripe to confirm your top-up.</p>
          <Button
            variant="outline"
            type="button"
            disabled={pending()}
            onClick={() => void props.refresh()}
          >
            Refresh balance
          </Button>
        </div>
      </Show>
      <Show when={props.billing.topUpStatus === "paid"}>
        <p role="status" class="text-sm">
          Stripe confirmed your top-up.
        </p>
      </Show>
      <div class="overflow-x-auto">
        <table class="w-full min-w-[34rem] text-start text-sm">
          <thead class="border-border border-b">
            <tr>
              <th scope="col" class="py-2 pr-3 font-medium">
                Meter
              </th>
              <th scope="col" class="px-3 py-2 font-medium">
                Included
              </th>
              <th scope="col" class="px-3 py-2 font-medium">
                Used
              </th>
              <th scope="col" class="px-3 py-2 font-medium">
                Remaining
              </th>
              <th scope="col" class="py-2 pl-3 font-medium">
                Overage rate
              </th>
            </tr>
          </thead>
          <tbody class="tabular-nums">
            <For each={props.billing.usage}>
              {(item) => {
                const unit =
                  item.meter === "storage"
                    ? "GB-month"
                    : item.meter === "compile"
                      ? "compile hours"
                      : "tokens";
                return (
                  <tr class="border-divider border-b">
                    <th scope="row" class="py-3 pr-3 font-medium">
                      {meterNames[item.meter]}{" "}
                      <span class="block text-xs font-normal">{unit}</span>
                    </th>
                    <td class="px-3 py-3">{units.format(item.included)}</td>
                    <td class="px-3 py-3">{units.format(item.used)}</td>
                    <td class="px-3 py-3">{units.format(item.remaining)}</td>
                    <td class="py-3 pl-3">
                      {item.meter === "storage"
                        ? `${preciseMoney().format(props.billing.storageRate)} / GB-month`
                        : item.meter === "compile"
                          ? `${preciseMoney().format(props.billing.compileRate)} / compile hour`
                          : "Per million tokens, by model"}
                    </td>
                  </tr>
                );
              }}
            </For>
          </tbody>
        </table>
      </div>
      <Show when={error()}>
        {(message) => (
          <p role="alert" class="text-sm">
            {message()}
          </p>
        )}
      </Show>
      <Show when={notice()}>
        {(message) => (
          <p role="status" class="text-sm">
            {message()}
          </p>
        )}
      </Show>
      <div class="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <form
          class="grid items-start gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const amount = Number(form.get("amount"));
            const savePaymentMethod = form.has("saveCard");
            void run(async () => {
              const amountCents = Math.round(amount * 100);
              if (
                checkout?.amountCents !== amountCents ||
                checkout.savePaymentMethod !== savePaymentMethod
              ) {
                checkout = {
                  id: crypto.randomUUID(),
                  amountCents,
                  savePaymentMethod,
                };
              }
              const result = await createPrepaidCheckout({
                ...checkout,
                organizationId: props.organizationId,
              });
              if (result.url) window.location.assign(result.url);
              else {
                checkout = null;
                setNotice(
                  "This checkout is closed. Continue to Stripe to start a new top-up.",
                );
              }
            });
          }}
        >
          <h3 class="font-medium">Add credit</h3>
          <Field class="grid gap-1 text-sm">
            <FieldLabel>
              Amount ({props.billing.currency.toUpperCase()})
            </FieldLabel>
            <NumberField
              name="amount"
              min={0.5}
              step={0.01}
              max={999999.99}
              format={{
                style: "currency",
                currency: props.billing.currency.toUpperCase(),
              }}
              required
            />
          </Field>
          <Field class="flex flex-row items-center gap-2 text-sm">
            <Switch name="saveCard">
              <SwitchThumb />
            </Switch>
            <FieldLabel>
              Save this card for optional automatic top-ups
            </FieldLabel>
          </Field>
          <Button class="justify-self-start" type="submit" disabled={pending()}>
            Continue to Stripe
          </Button>
        </form>
        <form
          class="grid items-start gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const threshold = Number(form.get("threshold"));
            const refill = Number(form.get("refill"));
            void run(async () => {
              await setPrepaidAutoRefill({
                organizationId: props.organizationId,
                settings: {
                  thresholdCents: Math.round(threshold * 100),
                  amountCents: Math.round(refill * 100),
                },
              });
              await props.refresh();
              setNotice("Auto-refill settings saved.");
            });
          }}
        >
          <h3 class="font-medium">Auto-refill {enabled() ? "on" : "off"}</h3>
          <Show when={props.billing.refillError}>
            {(message) => (
              <p role="alert" class="text-sm">
                {message()}
              </p>
            )}
          </Show>
          <Show
            when={props.billing.canRefill}
            fallback={
              <p class="text-sm">
                Save a card during a top-up to enable auto-refill.
              </p>
            }
          >
            <Field class="grid gap-1 text-sm">
              <FieldLabel>
                Balance threshold ({props.billing.currency.toUpperCase()})
              </FieldLabel>
              <NumberField
                name="threshold"
                min={0}
                step={0.01}
                max={999999.99}
                format={{
                  style: "currency",
                  currency: props.billing.currency.toUpperCase(),
                }}
                required
                defaultValue={
                  props.billing.refillThresholdCents === null
                    ? null
                    : props.billing.refillThresholdCents / 100
                }
              />
            </Field>
            <Field class="grid gap-1 text-sm">
              <FieldLabel>
                Refill amount ({props.billing.currency.toUpperCase()})
              </FieldLabel>
              <NumberField
                name="refill"
                min={0.5}
                step={0.01}
                max={999999.99}
                format={{
                  style: "currency",
                  currency: props.billing.currency.toUpperCase(),
                }}
                required
                defaultValue={
                  props.billing.refillAmountCents === null
                    ? null
                    : props.billing.refillAmountCents / 100
                }
              />
            </Field>
            <p class="text-sm">
              Texfolia charges your saved card automatically when your balance
              reaches the threshold.
            </p>
            <div class="flex flex-wrap gap-2">
              <Button type="submit" disabled={pending()}>
                {enabled() ? "Save auto-refill" : "Enable auto-refill"}
              </Button>
              <Show when={enabled()}>
                <Button
                  variant="outline"
                  type="button"
                  disabled={pending()}
                  onClick={() => {
                    void run(async () => {
                      await setPrepaidAutoRefill({
                        organizationId: props.organizationId,
                        settings: null,
                      });
                      await props.refresh();
                      setNotice("Auto-refill is off.");
                    });
                  }}
                >
                  Turn off
                </Button>
              </Show>
            </div>
          </Show>
        </form>
      </div>
      <Show when={props.billing.recentDebits.length > 0}>
        <Collapsible>
          <CollapsibleTrigger class="cursor-pointer text-sm font-medium">
            Recent debits
          </CollapsibleTrigger>
          <CollapsiblePanel keepMounted>
            <ul class="mt-2 divide-y text-sm">
              <For each={props.billing.recentDebits}>
                {(debit) => (
                  <li class="flex flex-wrap items-baseline justify-between gap-2 py-2">
                    <span>
                      {meterNames[debit.meter]} ·{" "}
                      {new Date(debit.at).toLocaleString()}
                    </span>
                    <span class="tabular-nums">
                      {preciseMoney().format(debit.amount)}
                    </span>
                    <span class="w-full text-xs break-all">{debit.id}</span>
                  </li>
                )}
              </For>
            </ul>
          </CollapsiblePanel>
        </Collapsible>
      </Show>
    </section>
  );
}
