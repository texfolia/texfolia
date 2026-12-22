import { compileNanosPerHour } from "#lib/server/billing/pricing.ts";
import { formatUsdFromNanos } from "#lib/usage-summary.ts";

export function load() {
  return {
    compileOverageRate: formatUsdFromNanos(Number(compileNanosPerHour)),
  };
}
