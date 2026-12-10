import { Button } from "@texfolia/ui/components/button";
import { Input } from "@texfolia/ui/components/input";
import { useRef, useState } from "react";

import {
  createPrepaidCheckout,
  setPrepaidAutoRefill,
} from "#/lib/billing/billing.functions";
import type { getPrepaidOverview } from "#/lib/billing/prepaid.server";

type PrepaidOverview = Awaited<ReturnType<typeof getPrepaidOverview>>;

const meterNames = { storage: "Storage", compile: "Compilation", ai: "AI" };

export function PrepaidBilling({
  billing,
  organizationId,
  refresh,
}: {
  billing: PrepaidOverview;
  organizationId?: string;
  refresh: () => Promise<unknown>;
}) {
  const money = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: billing.currency,
  });
  const preciseMoney = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: billing.currency,
    maximumFractionDigits: 9,
  });
  const units = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 6 });
  const [amount, setAmount] = useState("");
  const [saveCard, setSaveCard] = useState(false);
  const [threshold, setThreshold] = useState(
    billing.refillThresholdCents === null
      ? ""
      : String(billing.refillThresholdCents / 100),
  );
  const [refill, setRefill] = useState(
    billing.refillAmountCents === null
      ? ""
      : String(billing.refillAmountCents / 100),
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const checkout = useRef<{
    id: string;
    amountCents: number;
    savePaymentMethod: boolean;
  } | null>(null);
  const inFlight = useRef(false);
  const enabled = billing.refillThresholdCents !== null;

  async function run(action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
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
      inFlight.current = false;
    }
  }

  return (
    <section
      className="flex flex-col gap-6 border-t pt-8"
      aria-labelledby="prepaid-heading"
    >
      <div>
        <h2 id="prepaid-heading" className="text-xl font-semibold">
          Usage and prepaid credit
        </h2>
        <p className="text-muted-foreground mt-2 text-sm">
          {money.format(billing.available)} available for overages across all
          three meters. Allowances reset{" "}
          {billing.resetsAt.toLocaleDateString("en-US", {
            timeZone: "UTC",
            dateStyle: "long",
          })}{" "}
          (UTC).
        </p>
      </div>
      {billing.topUpStatus === "pending" && (
        <div className="flex items-center gap-3 text-sm">
          <p role="status">Waiting for Stripe to confirm your top-up.</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void refresh()}
          >
            Refresh balance
          </Button>
        </div>
      )}
      {billing.topUpStatus === "paid" && (
        <p role="status" className="text-sm">
          Stripe confirmed your top-up.
        </p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-muted-foreground border-b">
            <tr>
              <th scope="col" className="py-2 pr-3 font-medium">
                Meter
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Included
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Used
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Remaining
              </th>
              <th scope="col" className="py-2 pl-3 font-medium">
                Overage rate
              </th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {billing.usage.map(({ meter, included, used, remaining }) => {
              const unit =
                meter === "storage"
                  ? "GB-month"
                  : meter === "compile"
                    ? "compile hours"
                    : "tokens";
              return (
                <tr key={meter} className="border-b">
                  <th scope="row" className="py-3 pr-3 font-medium">
                    {meterNames[meter]}{" "}
                    <span className="text-muted-foreground block text-xs font-normal">
                      {unit}
                    </span>
                  </th>
                  <td className="px-3 py-3">{units.format(included)}</td>
                  <td className="px-3 py-3">{units.format(used)}</td>
                  <td className="px-3 py-3">{units.format(remaining)}</td>
                  <td className="py-3 pl-3">
                    {meter === "storage"
                      ? `${preciseMoney.format(billing.storageRate)} / GB-month`
                      : meter === "compile"
                        ? `${preciseMoney.format(billing.compileRate)} / compile hour`
                        : "Per million tokens, by model"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p role="alert" className="text-destructive text-sm empty:sr-only">
        {error}
      </p>
      <p role="status" className="text-muted-foreground text-sm empty:sr-only">
        {notice}
      </p>
      <div className="grid gap-6 md:grid-cols-2">
        <form
          className="flex flex-col items-start gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              const amountCents = Math.round(Number(amount) * 100);
              if (
                checkout.current?.amountCents !== amountCents ||
                checkout.current.savePaymentMethod !== saveCard
              )
                checkout.current = {
                  id: crypto.randomUUID(),
                  amountCents,
                  savePaymentMethod: saveCard,
                };
              const result = await createPrepaidCheckout({
                data: { ...checkout.current, organizationId },
              });
              if (result.url) window.location.assign(result.url);
              else {
                checkout.current = null;
                setNotice(
                  "This checkout is closed. Continue to Stripe to start a new top-up.",
                );
              }
            });
          }}
        >
          <h3 className="font-medium">Add credit</h3>
          <label className="flex flex-col gap-1 text-sm">
            Amount ({billing.currency.toUpperCase()})
            <Input
              type="number"
              min="0.50"
              step="0.01"
              max="999999.99"
              required
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={saveCard}
              onChange={(event) => setSaveCard(event.target.checked)}
            />
            Save this card for optional automatic top-ups
          </label>
          <Button type="submit" disabled={pending}>
            Continue to Stripe
          </Button>
        </form>
        <form
          className="flex flex-col items-start gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              await setPrepaidAutoRefill({
                data: {
                  organizationId,
                  settings: {
                    thresholdCents: Math.round(Number(threshold) * 100),
                    amountCents: Math.round(Number(refill) * 100),
                  },
                },
              });
              await refresh();
              setNotice("Auto-refill settings saved.");
            });
          }}
        >
          <h3 className="font-medium">Auto-refill {enabled ? "on" : "off"}</h3>
          {billing.refillError && (
            <p className="text-destructive text-sm">{billing.refillError}</p>
          )}
          {billing.canRefill ? (
            <>
              <label className="flex flex-col gap-1 text-sm">
                Balance threshold ({billing.currency.toUpperCase()})
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  max="999999.99"
                  required
                  value={threshold}
                  onChange={(event) => setThreshold(event.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                Refill amount ({billing.currency.toUpperCase()})
                <Input
                  type="number"
                  min="0.50"
                  step="0.01"
                  max="999999.99"
                  required
                  value={refill}
                  onChange={(event) => setRefill(event.target.value)}
                />
              </label>
              <p className="text-muted-foreground text-sm">
                Texfolia charges your saved card automatically when your balance
                reaches the threshold.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={pending}>
                  {enabled ? "Save auto-refill" : "Enable auto-refill"}
                </Button>
                {enabled && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={pending}
                    onClick={() => {
                      void run(async () => {
                        await setPrepaidAutoRefill({
                          data: { organizationId, settings: null },
                        });
                        await refresh();
                        setNotice("Auto-refill is off.");
                      });
                    }}
                  >
                    Turn off
                  </Button>
                )}
              </div>
            </>
          ) : (
            <p className="text-muted-foreground text-sm">
              Save a card during a top-up to enable auto-refill.
            </p>
          )}
        </form>
      </div>
      {billing.recentDebits.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm font-medium">
            Recent debits
          </summary>
          <ul className="mt-2 divide-y text-sm">
            {billing.recentDebits.map((debit) => (
              <li
                key={debit.id}
                className="flex flex-wrap items-baseline justify-between gap-2 py-2"
              >
                <span>
                  {meterNames[debit.meter]} · {debit.at.toLocaleString()}
                </span>
                <span className="tabular-nums">
                  {preciseMoney.format(debit.amount)}
                </span>
                <span className="text-muted-foreground w-full text-xs break-all">
                  {debit.sourceId}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
