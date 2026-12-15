import type { StripePlan } from "@better-auth/stripe";

export const mebibyte = 1024 * 1024;

export type ProductPlan = "free" | "pro" | "team";
export type PaidPlan = Exclude<ProductPlan, "free">;

/** How a plan's compiles are admitted and scheduled. */
type CompileLimits = {
  timeoutMs: number;
  fairUseMs: number;
  priority: number;
  yieldMs: number;
  submissionRateLimited: boolean;
};

/** What a plan includes per billing period before usage draws on prepaid credit. */
type UsageAllowance = {
  storageGbMonths: number;
  compileHours: number;
  aiTokens: number;
};

export type PlanLimits = {
  sourceFileBytes: number;
  sourceProjectBytes: number;
  collaborators: number | null;
  compile: CompileLimits;
  included: UsageAllowance;
};

/**
 * A plan as the Better Auth Stripe plugin takes it. The plugin gets the paid
 * plans with their Stripe price IDs added (see `createBillingPlugin`).
 */
export type Plan = Omit<StripePlan, "name" | "limits"> & {
  name: ProductPlan;
  title: string;
  monthlyUsd: number;
  limits: PlanLimits;
};

const paidLimits = {
  sourceFileBytes: 10 * mebibyte,
  sourceProjectBytes: 50 * mebibyte,
  collaborators: null,
  compile: {
    timeoutMs: 300_000,
    fairUseMs: 600_000,
    priority: 1,
    yieldMs: 0,
    submissionRateLimited: false,
  },
} as const;

/** Every plan: the single source of truth for names, prices, and limits. */
export const plans = {
  free: {
    name: "free",
    title: "Free",
    monthlyUsd: 0,
    limits: {
      sourceFileBytes: 5 * mebibyte,
      sourceProjectBytes: 25 * mebibyte,
      collaborators: 2,
      compile: {
        timeoutMs: 10_000,
        fairUseMs: 45_000,
        priority: 0,
        yieldMs: 25,
        submissionRateLimited: true,
      },
      included: { storageGbMonths: 0.1, compileHours: 1, aiTokens: 0 },
    },
  },
  pro: {
    name: "pro",
    title: "Pro",
    monthlyUsd: 15,
    limits: {
      ...paidLimits,
      included: { storageGbMonths: 5, compileHours: 20, aiTokens: 5_000_000 },
    },
  },
  team: {
    name: "team",
    title: "Team",
    monthlyUsd: 20,
    limits: {
      ...paidLimits,
      included: {
        storageGbMonths: 10,
        compileHours: 40,
        aiTokens: 10_000_000,
      },
    },
  },
} as const satisfies Record<ProductPlan, Plan>;

export const compileRollingWindowMs = 60 * 60_000;

/** What usage past a plan's allowance costs, in USD. Charged at cost. */
export const usagePrices = {
  storagePerGbMonthUsd: 0.015,
  compilePerHourUsd: 0.1,
} as const;

/** Texfolia charges AI at the gateway's logged cost times this. */
export const aiMarkup = 1.2;
