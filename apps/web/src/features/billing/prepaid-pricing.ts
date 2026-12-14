import { aiMarkup } from "./plans";
import { nanoDollars } from "./usage";

export const meters = ["storage", "compile", "ai"] as const;
export type Meter = (typeof meters)[number];
export const bytesPerGb = 1_000_000_000n;
export const msPerHour = 3_600_000n;
export const nanosPerCent = BigInt(nanoDollars / 100);
export const billingCurrency = "usd";

export function scaleCost(cost: bigint, units: bigint, per: bigint) {
  return (cost * units + per - 1n) / per;
}

/** A USD price per unit, in nano-dollars. */
export function unitRate(usd: number) {
  return BigInt(Math.round(usd * nanoDollars));
}

export function overageUnits(included: bigint, used: bigint, next: bigint) {
  const remaining = included > used ? included - used : 0n;
  return next > remaining ? next - remaining : 0n;
}

/** What an AI request costs: the gateway's logged cost times the AI markup. */
export function aiPrice(base: bigint) {
  return scaleCost(base, BigInt(Math.round(aiMarkup * 10_000)), 10_000n);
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
