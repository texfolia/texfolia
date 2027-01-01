import {
  SegmentedControl,
  SegmentedControlItem,
} from "#components/ui/segmented-control.tsx";
import {
  type BillingInterval,
  billingIntervals,
  plans,
} from "#lib/billing/pricing.ts";

/** Each paid plan gives the same months away, so one of them tells. */
const monthsFree = 12 - plans.pro.usd.year / plans.pro.usd.month;

/** Chooses to pay each month or each year. */
export function IntervalControl({
  value,
  onValueChange,
}: {
  value: BillingInterval;
  onValueChange: (interval: BillingInterval) => void;
}) {
  return (
    <SegmentedControl
      aria-label="Billing interval"
      value={value}
      onValueChange={(value) => {
        const interval = billingIntervals.find((one) => one === value);
        if (interval) onValueChange(interval);
      }}
    >
      <SegmentedControlItem value="month">Monthly</SegmentedControlItem>
      <SegmentedControlItem value="year">
        Annual
        <span className="text-success text-xs">{monthsFree} months free</span>
      </SegmentedControlItem>
    </SegmentedControl>
  );
}
