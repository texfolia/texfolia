import {
  formatCompileDuration,
  formatPrice,
  formatStorageBytes,
  nanosPerUsd,
  type PlanId,
  plans,
} from "#lib/billing/pricing.ts";

function describePlan(id: PlanId) {
  const { name, monthlyUsd, perMember, included } = plans[id];
  const { storageBytes, compileSeconds, aiNanos } = included;
  return {
    name,
    price: formatPrice(monthlyUsd),
    unit: monthlyUsd ? `/ ${perMember ? "user / " : ""}month` : "",
    features: [
      `${formatStorageBytes(storageBytes)} of storage`,
      `${formatCompileDuration(compileSeconds)} of compile time per month`,
      aiNanos
        ? `AI agent, with ${formatPrice(aiNanos / nanosPerUsd)} of credit per month`
        : "AI agent, with prepaid credit",
    ],
  };
}

const team = describePlan("team");

/** The plans as the site lists them. */
export const planList = [
  {
    ...describePlan("free"),
    featured: false,
    cta: "Get started",
    href: "/projects",
  },
  {
    ...describePlan("pro"),
    featured: true,
    cta: "Upgrade to Pro",
    href: "/settings/billing",
  },
  {
    ...team,
    features: [...team.features, "Shared billing and access controls"],
    featured: false,
    cta: "Create team",
    href: "/settings/billing",
  },
];
