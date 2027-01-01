import { Switch } from "#components/ui/switch.tsx";
import type { BillingInterval } from "#lib/billing/pricing.ts";

/** Chooses to pay for a year at a time, or for a month. */
export function IntervalSwitch({
  value,
  onValueChange,
}: {
  value: BillingInterval;
  onValueChange: (interval: BillingInterval) => void;
}) {
  return (
    <label className="text-muted-foreground flex w-fit cursor-pointer items-center gap-2 text-sm">
      <Switch
        checked={value === "year"}
        onCheckedChange={(isAnnual) =>
          onValueChange(isAnnual ? "year" : "month")
        }
      />
      Billed annually
    </label>
  );
}
