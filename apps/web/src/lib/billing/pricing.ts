import * as v from "valibot";

export const storageNanosPerGbMonth = 100_000_000n;
export const bytesPerGb = 1_000_000_000n;
export const compileNanosPerHour = 100_000_000n;

export const freeLimits = {
  storageBytes: 500 * 1024 * 1024,
  aiNanos: 2_000_000_000,
  compileSeconds: 60 * 60,
};

export const proPlan = {
  name: "pro",
  limits: {
    storageBytes: 10 * 1024 * 1024 * 1024,
    aiNanos: 20_000_000_000,
    compileSeconds: 10 * 60 * 60,
  },
} as const;

export const teamPlan = {
  name: "team",
  limits: {
    storageBytes: 50 * 1024 * 1024 * 1024,
    aiNanos: 50_000_000_000,
    compileSeconds: 30 * 60 * 60,
  },
} as const;

export type PlanTier = "free" | typeof proPlan.name | typeof teamPlan.name;

export function includedLimits(plan: PlanTier) {
  if (plan === proPlan.name) return proPlan.limits;
  if (plan === teamPlan.name) return teamPlan.limits;
  return freeLimits;
}

/** The agreed percentage added to Workers AI provider token rates. */
export const markupPercentSchema = v.optional(
  v.pipe(
    v.string(),
    v.decimal(),
    v.transform(Number),
    v.minValue(0),
    v.maxValue(100),
  ),
  "20",
);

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
