import {
  SegmentedControl,
  SegmentedControlItem,
} from "#components/ui/segmented-control.tsx";
import {
  type BillingInterval,
  billingIntervals,
  monthsFree,
} from "#lib/billing/pricing.ts";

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
