// Public plan names and monthly prices.
export const freePlan = { name: "Free", monthlyUsd: 0 } as const;

export const paidPlans = {
  pro: { name: "Pro", monthlyUsd: 15 },
  team: { name: "Team", monthlyUsd: 20 },
} as const;

export type ProductPlan = "free" | keyof typeof paidPlans;

type PublicPlanLimits = {
  sourceFileBytes: number;
  sourceProjectBytes: number;
  collaborators: number | null;
  compileTimeoutMs: number;
};

type CompileLimits = {
  fairUseMs: number;
  priority: number;
  yieldMs: number;
  submissionRateLimited: boolean;
};

export const mebibyte = 1024 * 1024;

const paidLimits: PublicPlanLimits = {
  sourceFileBytes: 10 * mebibyte,
  sourceProjectBytes: 50 * mebibyte,
  collaborators: null,
  compileTimeoutMs: 300_000,
};

export const publicPlanLimits: Readonly<Record<ProductPlan, PublicPlanLimits>> =
  {
    free: {
      sourceFileBytes: 5 * mebibyte,
      sourceProjectBytes: 25 * mebibyte,
      collaborators: 2,
      compileTimeoutMs: 10_000,
    },
    pro: paidLimits,
    team: paidLimits,
  };

const paidCompile: CompileLimits = {
  fairUseMs: 600_000,
  priority: 1,
  yieldMs: 0,
  submissionRateLimited: false,
};

// Client code imports publicPlanLimits so the rolling budget stays server-side.
export const planLimits: Readonly<
  Record<ProductPlan, PublicPlanLimits & { compile: CompileLimits }>
> = {
  free: {
    ...publicPlanLimits.free,
    compile: {
      fairUseMs: 45_000,
      priority: 0,
      yieldMs: 25,
      submissionRateLimited: true,
    },
  },
  pro: { ...publicPlanLimits.pro, compile: paidCompile },
  team: { ...publicPlanLimits.team, compile: paidCompile },
};

export const compileRollingWindowMs = 60 * 60_000;
