import {
  formatCompileDuration,
  formatPrice,
  formatStorageBytes,
  nanosPerUsd,
  type PlanId,
  plans,
  priceUnit,
} from "#lib/billing/pricing.ts";

function describePlan(id: PlanId) {
  const { name, usd, perMember, included } = plans[id];
  const { storageBytes, compileSeconds, aiNanos } = included;
  const each = perMember ? " per member" : "";
  return {
    name,
    price: formatPrice(usd.month),
    unit: usd.month ? priceUnit(id) : "",
    features: [
      `${formatStorageBytes(storageBytes)} of storage${each}`,
      `${formatCompileDuration(compileSeconds)} of compile time${each} per month`,
      aiNanos
        ? `AI agent, with ${formatPrice(aiNanos / nanosPerUsd)} of credit${each} per month`
        : "AI agent, with prepaid credit",
    ],
  };
}

const team = describePlan("team");

/** The plans as the home page lists them. */
export const planList = [
  describePlan("free"),
  describePlan("pro"),
  {
    ...team,
    features: [...team.features, "Shared billing and access controls"],
  },
];
