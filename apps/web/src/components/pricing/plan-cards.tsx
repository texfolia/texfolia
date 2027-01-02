import { IntervalSwitch } from "#components/interval-switch.tsx";
import { PlanButton } from "#components/pricing/plan-button.tsx";
import { PlanMark } from "#components/pricing/plan-mark.tsx";
import { PlanPrice } from "#components/pricing/plan-price.tsx";
import {
  type BillingInterval,
  formatCompileDuration,
  formatPrice,
  formatStorageBytes,
  nanosPerUsd,
  type PlanId,
  plans,
} from "#lib/billing/pricing.ts";

const storage = (id: PlanId) =>
  `${formatStorageBytes(plans[id].included.storageBytes)} of storage`;
const compileTime = (id: PlanId) =>
  `${formatCompileDuration(plans[id].included.compileSeconds)} of compile time a month`;

const offers: { id: PlanId; points: string[] }[] = [
  {
    id: "free",
    points: [
      storage("free"),
      compileTime("free"),
      "Live collaboration",
      "GitHub and GitLab",
    ],
  },
  {
    id: "pro",
    points: [
      "Everything in Free",
      storage("pro"),
      compileTime("pro"),
      `${formatPrice(plans.pro.included.aiNanos / nanosPerUsd)} of AI credit a month`,
    ],
  },
  {
    id: "team",
    points: [
      "Everything in Pro for every user",
      "Usage pooled across the team",
      "Shared projects on one bill",
      "Roles and teams",
    ],
  },
];

export function PlanCards({
  interval,
  onIntervalChange,
}: {
  interval: BillingInterval;
  onIntervalChange: (interval: BillingInterval) => void;
}) {
  return (
    <div className="mt-12 grid gap-4 md:grid-cols-3 lg:mt-16">
      {offers.map(({ id, points }) => (
        <section
          key={id}
          aria-label={plans[id].name}
          className="flex flex-col rounded-2xl border p-6 lg:p-8"
        >
          <h2 className="text-2xl leading-8 font-semibold tracking-[-0.02em]">
            {plans[id].name}
          </h2>
          <p className="mt-1.5 text-[1.0625rem] leading-7 font-medium tabular-nums">
            <PlanPrice
              plan={id}
              interval={interval}
              unitClassName="text-muted-foreground font-normal"
            />
          </p>
          <div className="text-muted-foreground mt-4 flex min-h-15 items-center border-y text-sm">
            {id === "free" ? (
              "Free for everyone"
            ) : (
              <IntervalSwitch
                value={interval}
                onValueChange={onIntervalChange}
              />
            )}
          </div>
          <ul className="mt-6 mb-14 flex flex-col gap-4 text-sm leading-5">
            {points.map((point) => (
              <li key={point} className="flex items-start gap-2">
                <PlanMark />
                {point}
              </li>
            ))}
          </ul>
          <PlanButton
            plan={id}
            interval={interval}
            size="xl"
            className="mt-auto w-full"
          />
        </section>
      ))}
    </div>
  );
}
