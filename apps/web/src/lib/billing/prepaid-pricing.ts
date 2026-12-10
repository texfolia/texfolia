import * as v from "valibot";

import { nanoDollars } from "./usage";

export const meters = ["storage", "compile", "ai"] as const;
export type Meter = (typeof meters)[number];
export const bytesPerGb = 1_000_000_000n;
export const msPerHour = 3_600_000n;
export const nanosPerCent = BigInt(nanoDollars / 100);
export const billingCurrency = "usd";

const quantity = v.pipe(
  v.number(),
  v.finite(),
  v.minValue(0),
  v.maxValue(1_000_000),
);
const natural = v.pipe(v.number(), v.safeInteger(), v.minValue(0));
const multiplierOrZero = v.pipe(natural, v.maxValue(1_000_000));
const multiplier = v.pipe(natural, v.minValue(1), v.maxValue(1_000_000));
const allowances = v.object({
  storageGbMonths: quantity,
  compileHours: quantity,
  aiTokens: natural,
});

const pricing = v.object({
  plans: v.object({ free: allowances, pro: allowances, team: allowances }),
  storage: v.object({ costPerGbMonthUsd: quantity, markupBps: multiplier }),
  compile: v.object({ costPerHourUsd: quantity, markupBps: multiplier }),
  // The logged cost reflects provider/model/token-type pricing. This factor
  // covers any routing fee charged separately from those logs.
  ai: v.object({
    routingFeeBps: multiplierOrZero,
    modelRoutingFeeBps: v.optional(v.record(v.string(), multiplierOrZero)),
    markupBps: multiplier,
  }),
});

export type PrepaidPricing = v.InferOutput<typeof pricing>;

export function prepaidPricing(value = process.env.PREPAID_USAGE_PRICING) {
  return value ? v.parse(pricing, JSON.parse(value)) : null;
}

export function scaleCost(cost: bigint, units: bigint, per: bigint) {
  return (cost * units + per - 1n) / per;
}

export function markedUpCost(cost: bigint, basisPoints: number) {
  return scaleCost(cost, BigInt(basisPoints), 10_000n);
}

export function unitRate(usd: number, markupBps: number) {
  return markedUpCost(BigInt(Math.round(usd * nanoDollars)), markupBps);
}

export function overageUnits(included: bigint, used: bigint, next: bigint) {
  const remaining = included > used ? included - used : 0n;
  return next > remaining ? next - remaining : 0n;
}

export function routingFeeFor(ai: PrepaidPricing["ai"], model: string) {
  return ai.modelRoutingFeeBps && Object.hasOwn(ai.modelRoutingFeeBps, model)
    ? (ai.modelRoutingFeeBps[model] ?? ai.routingFeeBps)
    : ai.routingFeeBps;
}

export function routedAiCost(
  base: bigint,
  ai: Pick<PrepaidPricing["ai"], "markupBps" | "routingFeeBps">,
) {
  return markedUpCost(
    markedUpCost(base, 10_000 + ai.routingFeeBps),
    ai.markupBps,
  );
}

/** Hold enough credit for any completion order by covering the highest rates first. */
export function priceHolds(
  holds: { id: string; units: bigint; cost: bigint; held: bigint }[],
  included: bigint,
  used: bigint,
) {
  const ordered = holds.toSorted((a, b) => {
    const difference = a.cost * b.units - b.cost * a.units;
    return difference < 0n
      ? -1
      : difference > 0n
        ? 1
        : a.id.localeCompare(b.id);
  });
  let allocated = used;
  return ordered.map((hold) => {
    const overage = overageUnits(included, allocated, hold.units);
    allocated += hold.units;
    return {
      ...hold,
      next: hold.units === 0n ? 0n : scaleCost(hold.cost, overage, hold.units),
    };
  });
}
