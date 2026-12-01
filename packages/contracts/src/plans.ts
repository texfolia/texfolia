// Public plan names and monthly prices.
export const freePlan = { name: "Free", monthlyUsd: 0 } as const;

export const paidPlans = {
  pro: { name: "Pro", monthlyUsd: 15 },
  team: { name: "Team", monthlyUsd: 20 },
} as const;
