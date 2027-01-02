import {
  type BillingInterval,
  formatPrice,
  monthlyUsd,
  type PlanId,
  priceUnit,
} from "#lib/billing/pricing.ts";

/** What a plan comes to each month. Its parent sets the size of the amount. */
export function PlanPrice({
  plan,
  interval,
  unitClassName,
}: {
  plan: PlanId;
  interval: BillingInterval;
  unitClassName?: string;
}) {
  return (
    <>
      {formatPrice(monthlyUsd(plan, interval))}
      <span className={unitClassName}>{priceUnit(plan)}</span>
    </>
  );
}
