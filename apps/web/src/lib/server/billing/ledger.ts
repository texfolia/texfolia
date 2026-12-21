import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import Stripe from "stripe";

import type { Db } from "#lib/server/db/index.ts";
import {
  creditEntry,
  organization,
  subscription,
  user,
} from "#lib/server/db/schema.ts";
import { parseOrganizationMetadata } from "#lib/server/organizations.ts";
import { PLAN_LIMITS, type PlanTier } from "#lib/usage-summary.ts";

export const NANOS_PER_CENT = 10_000_000n;
/** $0.10 per compile hour = 100,000,000 nanos per 3,600 seconds. */
export const COMPILE_NANOS_PER_HOUR = 100_000_000n;
export const TOP_UP_METADATA_KEY = "texfolia_prepaid_top_up";
export const ENTITLED_STATUSES = ["active", "trialing"] as const;

export interface AutoRefillConfig {
  enabled: boolean;
  thresholdCents: number;
  amountCents: number;
  paymentMethod?: string | null;
  lastError?: string | null;
}

export interface TopUpDetails {
  amountCents: number;
  auto: boolean;
  savePaymentMethod: boolean;
  stripeCustomerId: string;
  paymentMethod?: string;
  sessionId?: string;
  paymentIntentId?: string;
}

export function startOfCurrentBillingMonth(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

export function compileOverageNanos(overageSeconds: number): bigint {
  if (overageSeconds <= 0) return 0n;
  return (BigInt(overageSeconds) * COMPILE_NANOS_PER_HOUR + 3599n) / 3600n;
}

export async function getOrganizationPlanTier(
  db: Db,
  organizationId: string,
): Promise<PlanTier> {
  const subs = await db
    .select({ plan: subscription.plan, status: subscription.status })
    .from(subscription)
    .where(eq(subscription.referenceId, organizationId))
    .orderBy(desc(subscription.periodEnd))
    .limit(5);

  const active = subs.find(
    (s) => s.status === "active" || s.status === "trialing",
  );
  if (active?.plan === "team") return "team";
  if (active?.plan === "pro") return "pro";
  return "free";
}

/**
 * Returns the settled prepaid credit balance (in nanos) for an organization.
 */
export async function getPrepaidBalanceNanos(
  db: Db,
  organizationId: string,
): Promise<bigint> {
  const rows = await db
    .select({ amountNanos: creditEntry.amountNanos, state: creditEntry.state })
    .from(creditEntry)
    .where(eq(creditEntry.accountId, organizationId));
  let total = 0n;
  for (const r of rows) {
    if (r.state === "settled") total += r.amountNanos;
  }
  return total;
}

/**
 * Returns available prepaid balance after subtracting active in-flight usage
 * holds (`state === "pending"` with `holdUntil > now`) to prevent concurrent
 * overspend.
 */
export async function getAvailablePrepaidBalanceNanos(
  db: Db,
  organizationId: string,
  now = new Date(),
): Promise<bigint> {
  const rows = await db
    .select({
      kind: creditEntry.kind,
      state: creditEntry.state,
      amountNanos: creditEntry.amountNanos,
      holdUntil: creditEntry.holdUntil,
    })
    .from(creditEntry)
    .where(eq(creditEntry.accountId, organizationId));

  let total = 0n;
  for (const r of rows) {
    if (r.state === "settled") {
      total += r.amountNanos;
    } else if (
      r.kind === "usage" &&
      r.state === "pending" &&
      (!r.holdUntil || r.holdUntil.getTime() > now.getTime())
    ) {
      total += r.amountNanos; // negative reservation amount
    }
  }
  return total;
}

export async function readAutoRefillConfig(
  db: Db,
  organizationId: string,
): Promise<AutoRefillConfig> {
  const defaults: AutoRefillConfig = {
    enabled: false,
    thresholdCents: 500,
    amountCents: 2000,
    paymentMethod: null,
    lastError: null,
  };
  const [org] = await db
    .select({ metadata: organization.metadata })
    .from(organization)
    .where(eq(organization.id, organizationId))
    .limit(1);
  const meta = parseOrganizationMetadata(org?.metadata);
  const saved = meta.autoRefill as Partial<AutoRefillConfig> | undefined;
  return { ...defaults, ...saved };
}

export async function saveAutoRefillConfig(
  db: Db,
  organizationId: string,
  patch: Partial<AutoRefillConfig>,
): Promise<AutoRefillConfig> {
  const current = await readAutoRefillConfig(db, organizationId);
  const next: AutoRefillConfig = { ...current, ...patch };
  const [org] = await db
    .select({ metadata: organization.metadata })
    .from(organization)
    .where(eq(organization.id, organizationId))
    .limit(1);
  const meta = parseOrganizationMetadata(org?.metadata);
  meta.autoRefill = next;
  await db
    .update(organization)
    .set({ metadata: JSON.stringify(meta) })
    .where(eq(organization.id, organizationId));
  return next;
}

export async function reservePrepaidTopUp(
  db: Db,
  opts: {
    id?: string;
    organizationId: string;
    amountCents: number;
    auto: boolean;
    savePaymentMethod: boolean;
    stripeCustomerId: string;
    paymentMethod?: string;
  },
) {
  const id = opts.id ?? crypto.randomUUID();
  const details: TopUpDetails = {
    amountCents: opts.amountCents,
    auto: opts.auto,
    savePaymentMethod: opts.savePaymentMethod,
    stripeCustomerId: opts.stripeCustomerId,
    ...(opts.paymentMethod ? { paymentMethod: opts.paymentMethod } : {}),
  };
  const [entry] = await db
    .insert(creditEntry)
    .values({
      id,
      accountId: opts.organizationId,
      kind: "top_up",
      state: "pending",
      amountNanos: 0n,
      details: details as unknown as Record<string, unknown>,
    })
    .returning();
  return { entry, details };
}

async function getMonthCompileSecondsUsed(
  db: Db,
  organizationId: string,
  periodStart: Date,
  now = new Date(),
): Promise<number> {
  const rows = await db
    .select({
      units: creditEntry.units,
      state: creditEntry.state,
      holdUntil: creditEntry.holdUntil,
    })
    .from(creditEntry)
    .where(
      and(
        eq(creditEntry.accountId, organizationId),
        eq(creditEntry.kind, "usage"),
        eq(creditEntry.meter, "compile"),
        gte(creditEntry.periodStart, periodStart),
      ),
    );

  let used = 0;
  for (const r of rows) {
    if (r.state === "settled") {
      used += Number(r.units ?? 0n);
    } else if (
      r.state === "pending" &&
      (!r.holdUntil || r.holdUntil.getTime() > now.getTime())
    ) {
      used += Number(r.units ?? 0n);
    }
  }
  return used;
}

/**
 * Idempotently reserves compile budget for an organization before invoking the
 * compiler. Prevents concurrent overspend when the organization is in overage.
 */
export async function reserveCompileBudget(
  db: Db,
  opts: {
    reservationId: string;
    organizationId: string;
    maxDurationMs: number;
    userId?: string;
    projectId?: string;
    holdMs?: number;
  },
): Promise<
  | { ok: true; reservationId: string; plan: PlanTier; reservedNanos: bigint }
  | { ok: false; status: number; error: string }
> {
  const now = new Date();
  const periodStart = startOfCurrentBillingMonth(now);
  const plan = await getOrganizationPlanTier(db, opts.organizationId);
  const includedLimitSeconds = PLAN_LIMITS[plan].compileSeconds;
  const usedSeconds = await getMonthCompileSecondsUsed(
    db,
    opts.organizationId,
    periodStart,
    now,
  );

  const maxSeconds = Math.max(1, Math.ceil(opts.maxDurationMs / 1000));
  const remainingIncluded = Math.max(0, includedLimitSeconds - usedSeconds);
  const expectedIncluded = Math.min(maxSeconds, remainingIncluded);
  const expectedOverage = Math.max(0, maxSeconds - expectedIncluded);
  const reservedNanos = compileOverageNanos(expectedOverage);

  if (reservedNanos > 0n) {
    const available = await getAvailablePrepaidBalanceNanos(
      db,
      opts.organizationId,
      now,
    );
    if (available < reservedNanos) {
      return {
        ok: false,
        status: 402,
        error:
          "Compile allowance exhausted and prepaid credit balance is insufficient. Add prepaid credits in Billing settings.",
      };
    }
  }

  const holdUntil = new Date(
    now.getTime() +
      (opts.holdMs ?? Math.max(opts.maxDurationMs + 30_000, 120_000)),
  );

  await db
    .insert(creditEntry)
    .values({
      id: opts.reservationId,
      accountId: opts.organizationId,
      kind: "usage",
      state: "pending",
      amountNanos: -reservedNanos,
      meter: "compile",
      units: BigInt(maxSeconds),
      includedUnits: BigInt(expectedIncluded),
      quotedNanos: reservedNanos,
      periodStart,
      holdUntil,
      userId: opts.userId ?? null,
      projectId: opts.projectId ?? null,
    })
    .onConflictDoNothing();

  return {
    ok: true,
    reservationId: opts.reservationId,
    plan,
    reservedNanos,
  };
}

/**
 * Idempotently settles (or voids) a compile reservation using actual compiler
 * execution time (`compileMs`). Excludes queue wait and Texfolia infra failures.
 */
export async function settleCompileReservation(
  db: Db,
  opts: {
    reservationId: string;
    organizationId: string;
    compileMs: number;
    billable: boolean;
    outcome: string;
    queueWaitMs?: number;
    stripeClient?: Pick<Stripe, "paymentIntents">;
    stripeKey?: string;
  },
): Promise<{
  settled: boolean;
  billableSeconds: number;
  chargedNanos: bigint;
  autoRefillTriggered: boolean;
}> {
  const [existing] = await db
    .select()
    .from(creditEntry)
    .where(eq(creditEntry.id, opts.reservationId))
    .limit(1);

  if (!existing || existing.state !== "pending") {
    return {
      settled: false,
      billableSeconds: 0,
      chargedNanos: 0n,
      autoRefillTriggered: false,
    };
  }

  if (!opts.billable || opts.compileMs <= 0) {
    await db
      .update(creditEntry)
      .set({
        state: "failed",
        amountNanos: 0n,
        units: 0n,
        includedUnits: 0n,
        quotedNanos: 0n,
        holdUntil: null,
        details: {
          outcome: opts.outcome,
          compileMs: Math.max(0, Math.round(opts.compileMs)),
          queueWaitMs: opts.queueWaitMs ?? 0,
          billable: false,
        },
      })
      .where(
        and(
          eq(creditEntry.id, opts.reservationId),
          eq(creditEntry.state, "pending"),
        ),
      );
    return {
      settled: true,
      billableSeconds: 0,
      chargedNanos: 0n,
      autoRefillTriggered: false,
    };
  }

  const billableSeconds = Math.max(1, Math.ceil(opts.compileMs / 1000));
  const periodStart = existing.periodStart ?? startOfCurrentBillingMonth();
  const plan = await getOrganizationPlanTier(db, opts.organizationId);
  const includedLimitSeconds = PLAN_LIMITS[plan].compileSeconds;

  // Count already-settled compile seconds in this billing period (excluding this pending row).
  const settledRows = await db
    .select({ units: creditEntry.units })
    .from(creditEntry)
    .where(
      and(
        eq(creditEntry.accountId, opts.organizationId),
        eq(creditEntry.kind, "usage"),
        eq(creditEntry.meter, "compile"),
        eq(creditEntry.state, "settled"),
        gte(creditEntry.periodStart, periodStart),
      ),
    );
  const settledUsedSeconds = settledRows.reduce(
    (sum, r) => sum + Number(r.units ?? 0n),
    0,
  );
  const remainingIncluded = Math.max(
    0,
    includedLimitSeconds - settledUsedSeconds,
  );
  const includedSeconds = Math.min(billableSeconds, remainingIncluded);
  const overageSeconds = Math.max(0, billableSeconds - includedSeconds);
  const chargedNanos = compileOverageNanos(overageSeconds);

  const updated = await db
    .update(creditEntry)
    .set({
      state: "settled",
      amountNanos: -chargedNanos,
      units: BigInt(billableSeconds),
      includedUnits: BigInt(includedSeconds),
      quotedNanos: chargedNanos,
      holdUntil: null,
      details: {
        outcome: opts.outcome,
        compileMs: Math.round(opts.compileMs),
        queueWaitMs: opts.queueWaitMs ?? 0,
        billable: true,
      },
    })
    .where(
      and(
        eq(creditEntry.id, opts.reservationId),
        eq(creditEntry.state, "pending"),
      ),
    )
    .returning({ id: creditEntry.id });

  if (updated.length === 0) {
    return {
      settled: false,
      billableSeconds: 0,
      chargedNanos: 0n,
      autoRefillTriggered: false,
    };
  }

  let autoRefillTriggered = false;
  if (chargedNanos > 0n) {
    const stripe =
      opts.stripeClient ??
      (opts.stripeKey ? new Stripe(opts.stripeKey) : undefined);
    if (stripe) {
      const [org] = await db
        .select({ stripeCustomerId: organization.stripeCustomerId })
        .from(organization)
        .where(eq(organization.id, opts.organizationId))
        .limit(1);
      if (org?.stripeCustomerId) {
        const { runAutoRefillIfDue } =
          await import("#lib/server/billing/stripe.ts");
        const refill = await runAutoRefillIfDue(db, stripe, {
          organizationId: opts.organizationId,
          stripeCustomerId: org.stripeCustomerId,
        }).catch(() => ({ triggered: false }));
        autoRefillTriggered = refill.triggered;
      }
    }
  }

  return {
    settled: true,
    billableSeconds,
    chargedNanos,
    autoRefillTriggered,
  };
}

export async function recordUsageAndMaybeAutoRefill(
  db: Db,
  opts: {
    organizationId: string;
    meter: "compile" | "ai" | "storage";
    costNanos: bigint;
    units?: bigint;
    includedUnits?: bigint;
    userId?: string;
    projectId?: string;
    stripeClient?: Pick<Stripe, "paymentIntents">;
    stripeKey?: string;
  },
): Promise<{ usageEntryId: string; autoRefillTriggered: boolean }> {
  const usageEntryId = `usage:${opts.meter}:${crypto.randomUUID()}`;
  const periodStart = startOfCurrentBillingMonth();
  const absCost = opts.costNanos >= 0n ? opts.costNanos : -opts.costNanos;
  await db.insert(creditEntry).values({
    id: usageEntryId,
    accountId: opts.organizationId,
    kind: "usage",
    state: "settled",
    amountNanos: -absCost,
    meter: opts.meter,
    units: opts.units ?? 1n,
    includedUnits: opts.includedUnits ?? 0n,
    quotedNanos: absCost,
    periodStart,
    userId: opts.userId ?? null,
    projectId: opts.projectId ?? null,
  });

  const stripe =
    opts.stripeClient ??
    (opts.stripeKey ? new Stripe(opts.stripeKey) : undefined);
  if (!stripe) return { usageEntryId, autoRefillTriggered: false };

  const [org] = await db
    .select({ stripeCustomerId: organization.stripeCustomerId })
    .from(organization)
    .where(eq(organization.id, opts.organizationId))
    .limit(1);
  if (!org?.stripeCustomerId) {
    return { usageEntryId, autoRefillTriggered: false };
  }

  const { runAutoRefillIfDue } = await import("#lib/server/billing/stripe.ts");
  const refill = await runAutoRefillIfDue(db, stripe, {
    organizationId: opts.organizationId,
    stripeCustomerId: org.stripeCustomerId,
  });
  return { usageEntryId, autoRefillTriggered: refill.triggered };
}

export async function hasInFlightAutoRefill(
  db: Db,
  organizationId: string,
): Promise<boolean> {
  const rows = await db
    .select({ id: creditEntry.id, details: creditEntry.details })
    .from(creditEntry)
    .where(
      and(
        eq(creditEntry.accountId, organizationId),
        eq(creditEntry.kind, "top_up"),
        inArray(creditEntry.state, ["pending", "review"]),
      ),
    );
  return rows.some(
    (r) => (r.details as { auto?: unknown } | null)?.auto === true,
  );
}

export async function reserveAgentBudget(
  db: Db,
  opts: {
    organizationId: string;
    userId: string;
    projectId: string;
    turnId: string;
    maximumNanos: bigint;
  },
) {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`ai:${opts.organizationId}`}, 0))`,
    );
    const now = new Date();
    const periodStart = startOfCurrentBillingMonth(now);
    const plan = await getOrganizationPlanTier(
      tx as unknown as Db,
      opts.organizationId,
    );
    const [accountUsage] = await tx
      .select({
        nanos: sql<string>`coalesce(sum(coalesce(${creditEntry.quotedNanos}, -${creditEntry.amountNanos})), 0)`,
        memberNanos: sql<string>`coalesce(sum(coalesce(${creditEntry.quotedNanos}, -${creditEntry.amountNanos})) filter (where ${creditEntry.userId} = ${opts.userId}), 0)`,
      })
      .from(creditEntry)
      .where(
        and(
          eq(creditEntry.accountId, opts.organizationId),
          eq(creditEntry.meter, "ai"),
          eq(creditEntry.periodStart, periodStart),
          sql`(${creditEntry.state} = 'settled' or (${creditEntry.state} = 'pending' and ${creditEntry.holdUntil} > ${now.toISOString()}::timestamptz))`,
        ),
      );
    const maxNanos = BigInt(PLAN_LIMITS[plan].aiNanos);
    if (BigInt(accountUsage?.nanos ?? 0) + opts.maximumNanos > maxNanos)
      return false;
    const [memberSettings] = await tx
      .select({ settings: user.settings })
      .from(user)
      .where(eq(user.id, opts.userId));
    const cap = (memberSettings?.settings as { aiCapNanos?: unknown } | null)
      ?.aiCapNanos;
    if (
      typeof cap === "number" &&
      Number.isSafeInteger(cap) &&
      cap >= 0 &&
      BigInt(accountUsage?.memberNanos ?? 0) + opts.maximumNanos > BigInt(cap)
    )
      return false;
    await tx.insert(creditEntry).values({
      id: `ai:${opts.turnId}`,
      accountId: opts.organizationId,
      kind: "usage",
      state: "pending",
      meter: "ai",
      amountNanos: 0n,
      quotedNanos: opts.maximumNanos,
      periodStart,
      holdUntil: new Date(now.getTime() + 180_000),
      units: 0n,
      includedUnits: 0n,
      userId: opts.userId,
      projectId: opts.projectId,
      turnId: opts.turnId,
    });
    return true;
  });
}

export async function settleAgentBudget(
  db: Db,
  turnId: string,
  usage: {
    inputTokens: number;
    outputTokens: number;
    costNanos: bigint;
    reported: boolean;
  },
) {
  await db
    .update(creditEntry)
    .set({
      state: usage.reported ? "settled" : "failed",
      amountNanos: 0n,
      quotedNanos: usage.costNanos,
      includedUnits: BigInt(usage.inputTokens + usage.outputTokens),
      units: BigInt(usage.inputTokens + usage.outputTokens),
      holdUntil: null,
      details: {
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
      },
    })
    .where(
      and(eq(creditEntry.id, `ai:${turnId}`), eq(creditEntry.state, "pending")),
    );
}
