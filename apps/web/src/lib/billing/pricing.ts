/*
 * What Texfolia costs. The docs state these amounts too: when one changes,
 * update `apps/docs/content/docs/(guide)/billing.md` and `ai-assistant.md`.
 */

const mebibyte = 1024 * 1024;
export const gibibyte = 1024 * mebibyte;
export const hour = 60 * 60;
/** Money is counted in billionths of a US dollar. */
export const nanosPerUsd = 1_000_000_000;

/**
 * What a plan costs for a month or a year, and what it includes each month.
 * Both are for each member where `perMember` is set, and the whole workspace
 * shares what is included.
 */
export const plans = {
  free: {
    name: "Free",
    usd: { month: 0, year: 0 },
    perMember: false,
    included: {
      storageBytes: 500 * mebibyte,
      compileSeconds: hour,
      aiNanos: 0,
    },
  },
  pro: {
    name: "Pro",
    usd: { month: 15, year: 144 },
    perMember: false,
    included: {
      storageBytes: 10 * gibibyte,
      compileSeconds: 10 * hour,
      aiNanos: 5 * nanosPerUsd,
    },
  },
  team: {
    name: "Team",
    usd: { month: 20, year: 192 },
    perMember: true,
    included: {
      storageBytes: 10 * gibibyte,
      compileSeconds: 10 * hour,
      aiNanos: 5 * nanosPerUsd,
    },
  },
} as const;

export type PlanId = keyof typeof plans;
export type PaidPlanId = Exclude<PlanId, "free">;

/** How often a plan is paid, as Stripe names it. */
export const billingIntervals = ["month", "year"] as const;
export type BillingInterval = (typeof billingIntervals)[number];
/** What a year of any paid plan saves over twelve months. */
export const annualSavingPercent = Math.round(
  100 - (100 * plans.pro.usd.year) / (12 * plans.pro.usd.month),
);

/** What a plan comes to each month, which is a whole number of dollars. */
export const monthlyUsd = (id: PlanId, interval: BillingInterval) =>
  interval === "year" ? plans[id].usd.year / 12 : plans[id].usd.month;

/** What a plan's price is for: `/month`, or `/seat/month`. */
export const priceUnit = (id: PlanId) =>
  plans[id].perMember ? "/seat/month" : "/month";

/** What a workspace with `seats` paid seats can use before prepaid credit. */
export function includedUsage(id: PlanId, seats: number) {
  const { perMember, included } = plans[id];
  const shares = perMember ? seats : 1;
  return {
    storageBytes: included.storageBytes * shares,
    compileSeconds: included.compileSeconds * shares,
    aiNanos: included.aiNanos * shares,
  };
}

/** What use beyond a plan costs, paid from prepaid credit. */
export const storageNanosPerGbMonth = 100_000_000n;
export const bytesPerGb = 1_000_000_000n;
export const compileNanosPerHour = 100_000_000n;
/** Added to what the model's provider charges. */
export const aiMarkupPercent = 20;

export type AgentTokenRates = {
  inputNanosPerMillion: number;
  outputNanosPerMillion: number;
};

export function agentCostNanos(
  rates: AgentTokenRates,
  inputTokens: number,
  outputTokens: number,
) {
  const scaled =
    BigInt(inputTokens) * BigInt(rates.inputNanosPerMillion) +
    BigInt(outputTokens) * BigInt(rates.outputNanosPerMillion);
  return (scaled + 999_999n) / 1_000_000n;
}

/** How much prepaid credit can be bought at once. */
export const topUpUsd = { min: 5, max: 5000 } as const;

/** Whole dollars have no cents: $5, but $0.10. */
export function formatPrice(usd: number) {
  return Number.isInteger(usd)
    ? `$${usd.toLocaleString("en-US")}`
    : `$${usd.toFixed(2)}`;
}

/** An amount in a running total, always with cents. */
export function formatUsdFromNanos(nanos: number) {
  const usd = Math.max(0, nanos) / nanosPerUsd;
  return usd > 0 && usd < 0.01
    ? "<$0.01"
    : `$${usd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatStorageBytes(bytes: number) {
  const safe = Math.max(0, bytes);
  if (safe >= gibibyte) {
    const gb = safe / gibibyte;
    return `${gb >= 10 ? Math.round(gb) : gb.toFixed(1)} GB`;
  }
  if (safe >= mebibyte) {
    const mb = safe / mebibyte;
    return `${mb >= 100 ? Math.round(mb) : mb.toFixed(1)} MB`;
  }
  if (safe >= 1024) return `${Math.round(safe / 1024)} KB`;
  return `${Math.round(safe)} B`;
}

export function formatCompileDuration(seconds: number) {
  if (seconds > 0 && seconds < 60) return `${Math.ceil(seconds)} sec`;
  const minutes = Math.max(0, Math.round(seconds / 60));
  const hours = Math.floor(minutes / 60);
  if (!hours) return `${minutes} min`;
  return minutes % 60 ? `${hours} hr ${minutes % 60} min` : `${hours} hr`;
}
