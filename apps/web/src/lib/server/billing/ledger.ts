import { and, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import * as v from "valibot";

import {
  type AgentTokenRates,
  compileNanosPerHour,
  includedUsage,
  type PlanId,
} from "#lib/billing/pricing.ts";
import type { RefillClient } from "#lib/server/billing/stripe.ts";
import type { Db, Transaction } from "#lib/server/db/index.ts";
import {
  creditEntry,
  organization,
  project,
  projectNode,
  subscription,
} from "#lib/server/db/schema.ts";
import { parseOrganizationMetadata } from "#lib/server/organizations.ts";

const meterLimit = v.optional(
  v.nullable(v.pipe(v.number(), v.safeInteger(), v.minValue(0))),
);
export const meterSettingsSchema = v.object({
  aiNanos: meterLimit,
  compileSeconds: meterLimit,
  storageBytes: meterLimit,
});

export async function getMeterSettings(
  db: Db | Transaction,
  organizationId: string,
) {
  const [org] = await db
    .select({ settings: organization.settings })
    .from(organization)
    .where(eq(organization.id, organizationId));
  const parsed = v.safeParse(meterSettingsSchema, org?.settings);
  return parsed.success ? parsed.output : {};
}

export async function lockOrganizationWallet(
  db: Db | Transaction,
  organizationId: string,
) {
  await db.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${organizationId}, 0))`,
  );
}

export async function getOrganizationStorageBytes(
  db: Db | Transaction,
  organizationId: string,
) {
  const [row] = await db
    .select({ bytes: sql<string>`coalesce(sum(${projectNode.sizeBytes}), 0)` })
    .from(projectNode)
    .innerJoin(project, eq(project.id, projectNode.projectId))
    .where(
      and(
        eq(project.organizationId, organizationId),
        isNull(project.deletedAt),
        isNull(projectNode.deletedAt),
      ),
    );
  return BigInt(row?.bytes ?? 0);
}

export const NANOS_PER_CENT = 10_000_000n;
export const TOP_UP_METADATA_KEY = "texfolia_prepaid_top_up";
export const ENTITLED_STATUSES = ["active", "trialing"] as const;
export const isEntitled = (status: string | null | undefined) =>
  ENTITLED_STATUSES.some((entitled) => entitled === status);
/** Statuses of a subscription that never started or is over, as Stripe says. */
export const ENDED_STATUSES = ["canceled", "incomplete", "incomplete_expired"];

const cents = v.pipe(v.number(), v.safeInteger(), v.minValue(0));
const autoRefillSchema = v.object({
  enabled: v.optional(v.boolean(), false),
  thresholdCents: v.optional(cents, 500),
  amountCents: v.optional(v.pipe(cents, v.minValue(1)), 2000),
  paymentMethod: v.optional(v.nullable(v.string()), null),
  lastError: v.optional(v.nullable(v.string()), null),
});
export type AutoRefillConfig = v.InferOutput<typeof autoRefillSchema>;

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
  return (BigInt(overageSeconds) * compileNanosPerHour + 3599n) / 3600n;
}

/** The plan an organization has now, and what it includes each month. */
export async function getOrganizationPlan(
  db: Db | Transaction,
  organizationId: string,
) {
  const [active] = await db
    .select({
      plan: subscription.plan,
      seats: sql<
        number | null
      >`coalesce(${subscription.paidSeats}, ${subscription.seats})`,
    })
    .from(subscription)
    .where(
      and(
        eq(subscription.referenceId, organizationId),
        inArray(subscription.status, [...ENTITLED_STATUSES]),
      ),
    )
    .orderBy(desc(subscription.periodEnd))
    .limit(1);

  const id: PlanId =
    active?.plan === "team" || active?.plan === "pro" ? active.plan : "free";
  return { id, included: includedUsage(id, active?.seats ?? 1) };
}

/**
 * Returns the settled prepaid credit balance (in nanos) for an organization.
 */
export async function getPrepaidBalanceNanos(
  db: Db | Transaction,
  organizationId: string,
): Promise<bigint> {
  const [row] = await db
    .select({
      balance: sql<string>`coalesce(sum(${creditEntry.amountNanos}), 0)`,
    })
    .from(creditEntry)
    .where(
      and(
        eq(creditEntry.accountId, organizationId),
        eq(creditEntry.state, "settled"),
      ),
    );
  return BigInt(row?.balance ?? 0);
}

/**
 * Returns available prepaid balance after subtracting active in-flight usage
 * holds (`state === "pending"` with `holdUntil > now`) to prevent concurrent
 * overspend.
 */
export async function getAvailablePrepaidBalanceNanos(
  db: Db | Transaction,
  organizationId: string,
  now = new Date(),
): Promise<bigint> {
  const [row] = await db
    .select({
      balance: sql<string>`coalesce(sum(${creditEntry.amountNanos}), 0)`,
    })
    .from(creditEntry)
    .where(
      and(
        eq(creditEntry.accountId, organizationId),
        sql`(${creditEntry.state} = 'settled' or (
        ${creditEntry.kind} = 'usage' and ${creditEntry.state} = 'pending' and
        (${creditEntry.holdUntil} is null or ${creditEntry.holdUntil} > ${now.toISOString()}::timestamptz)
      ))`,
      ),
    );
  return BigInt(row?.balance ?? 0);
}

async function readMetadata(db: Db | Transaction, organizationId: string) {
  const [org] = await db
    .select({ metadata: organization.metadata })
    .from(organization)
    .where(eq(organization.id, organizationId));
  return parseOrganizationMetadata(org?.metadata);
}

const parseAutoRefill = ({ autoRefill }: Record<string, unknown>) =>
  v.parse(
    v.fallback(autoRefillSchema, v.parse(autoRefillSchema, {})),
    autoRefill,
  );

export async function readAutoRefillConfig(
  db: Db | Transaction,
  organizationId: string,
): Promise<AutoRefillConfig> {
  return parseAutoRefill(await readMetadata(db, organizationId));
}

export async function saveAutoRefillConfig(
  db: Db | Transaction,
  organizationId: string,
  patch: Partial<AutoRefillConfig>,
) {
  const metadata = await readMetadata(db, organizationId);
  const autoRefill = { ...parseAutoRefill(metadata), ...patch };
  await db
    .update(organization)
    .set({ metadata: JSON.stringify({ ...metadata, autoRefill }) })
    .where(eq(organization.id, organizationId));
}

export async function reservePrepaidTopUp(
  db: Db | Transaction,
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
      details: { ...details },
    })
    .returning();
  return { entry, details };
}

async function getMonthCompileSecondsUsed(
  db: Db | Transaction,
  organizationId: string,
  periodStart: Date,
  now = new Date(),
) {
  const [row] = await db
    .select({
      used: sql<string>`coalesce(sum(${creditEntry.units}), 0)`,
      included: sql<string>`coalesce(sum(${creditEntry.includedUnits}), 0)`,
    })
    .from(creditEntry)
    .where(
      and(
        eq(creditEntry.accountId, organizationId),
        eq(creditEntry.kind, "usage"),
        eq(creditEntry.meter, "compile"),
        eq(creditEntry.periodStart, periodStart),
        sql`(${creditEntry.state} = 'settled' or (${creditEntry.state} = 'pending' and ${creditEntry.holdUntil} > ${now.toISOString()}::timestamptz))`,
      ),
    );
  return { used: Number(row?.used ?? 0), included: Number(row?.included ?? 0) };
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
  | { ok: true; reservationId: string; plan: PlanId; reservedNanos: bigint }
  | { ok: false; status: number; error: string }
> {
  return db.transaction(async (tx) => {
    await lockOrganizationWallet(tx, opts.organizationId);
    const [existing] = await tx
      .select({ id: creditEntry.id })
      .from(creditEntry)
      .where(
        and(
          eq(creditEntry.id, opts.reservationId),
          eq(creditEntry.accountId, opts.organizationId),
        ),
      );
    if (existing) {
      return {
        ok: false,
        status: 409,
        error: "This compile already has a billing reservation.",
      };
    }
    const now = new Date();
    const periodStart = startOfCurrentBillingMonth(now);
    const plan = await getOrganizationPlan(tx, opts.organizationId);
    const { used, included } = await getMonthCompileSecondsUsed(
      tx,
      opts.organizationId,
      periodStart,
      now,
    );

    const maxSeconds = Math.max(1, Math.ceil(opts.maxDurationMs / 1000));
    const cap = (await getMeterSettings(tx, opts.organizationId))
      .compileSeconds;
    if (cap != null && used + maxSeconds > cap) {
      return {
        ok: false,
        status: 402,
        error: "Organization compile limit reached.",
      };
    }
    const remainingIncluded = Math.max(
      0,
      plan.included.compileSeconds - included,
    );
    const expectedIncluded = Math.min(maxSeconds, remainingIncluded);
    const expectedOverage = Math.max(0, maxSeconds - expectedIncluded);
    const reservedNanos = compileOverageNanos(expectedOverage);

    if (reservedNanos > 0n) {
      const available = await getAvailablePrepaidBalanceNanos(
        tx,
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

    await tx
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
      plan: plan.id,
      reservedNanos,
    };
  });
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
    stripeClient?: RefillClient;
  },
): Promise<{
  settled: boolean;
  billableSeconds: number;
  chargedNanos: bigint;
  autoRefillTriggered: boolean;
}> {
  const { settled, billableSeconds, chargedNanos } = await db.transaction(
    async (tx) => {
      await lockOrganizationWallet(tx, opts.organizationId);
      const [existing] = await tx
        .select()
        .from(creditEntry)
        .where(
          and(
            eq(creditEntry.id, opts.reservationId),
            eq(creditEntry.accountId, opts.organizationId),
            eq(creditEntry.meter, "compile"),
          ),
        )
        .limit(1);

      if (!existing || existing.state !== "pending") {
        return {
          settled: false,
          billableSeconds: 0,
          chargedNanos: 0n,
        };
      }

      if (!opts.billable || opts.compileMs <= 0) {
        await tx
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
        };
      }

      const billableSeconds = Math.max(1, Math.ceil(opts.compileMs / 1000));
      const includedSeconds = Math.min(
        billableSeconds,
        Number(existing.includedUnits ?? 0n),
      );
      const overageSeconds = Math.max(0, billableSeconds - includedSeconds);
      const chargedNanos = compileOverageNanos(overageSeconds);

      const updated = await tx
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
        };
      }

      return { settled: true, billableSeconds, chargedNanos };
    },
  );
  const autoRefillTriggered =
    chargedNanos > 0n
      ? await refillAfterCharge(db, opts.organizationId, opts.stripeClient)
      : false;
  return { settled, billableSeconds, chargedNanos, autoRefillTriggered };
}

export async function refillWallet(
  db: Db,
  organizationId: string,
  stripeClient?: RefillClient,
) {
  if (!stripeClient) return false;
  const [org] = await db
    .select({ stripeCustomerId: organization.stripeCustomerId })
    .from(organization)
    .where(eq(organization.id, organizationId));
  if (!org?.stripeCustomerId) return false;
  const { runAutoRefillIfDue } = await import("#lib/server/billing/stripe.ts");
  const refill = await runAutoRefillIfDue(db, stripeClient, {
    organizationId,
    stripeCustomerId: org.stripeCustomerId,
  });
  return refill.triggered;
}

/** The charge already stands, so a failed refill waits for the next one. */
async function refillAfterCharge(
  db: Db,
  organizationId: string,
  stripeClient?: RefillClient,
) {
  try {
    return await refillWallet(db, organizationId, stripeClient);
  } catch (cause) {
    console.error("Automatic refill failed", organizationId, cause);
    return false;
  }
}

export async function hasInFlightAutoRefill(
  db: Db | Transaction,
  organizationId: string,
): Promise<boolean> {
  const [refill] = await db
    .select({ id: creditEntry.id })
    .from(creditEntry)
    .where(
      and(
        eq(creditEntry.accountId, organizationId),
        eq(creditEntry.kind, "top_up"),
        inArray(creditEntry.state, ["pending", "review"]),
        sql`${creditEntry.details} ->> 'auto' = 'true'`,
      ),
    )
    .limit(1);
  return !!refill;
}

/** Long enough for any model call. A run that is lost settles its own hold. */
const AGENT_HOLD_MS = 60 * 60_000;

/**
 * Holds `maximumNanos` for everything a run has used and its next model call,
 * from the plan's monthly credit first and then from prepaid credit. Call it
 * before each one: it raises the run's hold rather than adding another.
 */
export async function reserveAgentBudget(
  db: Db,
  opts: {
    organizationId: string;
    userId: string;
    projectId: string;
    runId: string;
    maximumNanos: bigint;
    rates: AgentTokenRates;
  },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const id = `ai:${opts.runId}`;
  return db.transaction(async (tx) => {
    await lockOrganizationWallet(tx, opts.organizationId);
    const now = new Date();
    const [held] = await tx
      .select()
      .from(creditEntry)
      .where(eq(creditEntry.id, id));
    if (
      held &&
      (held.accountId !== opts.organizationId || held.state !== "pending")
    )
      return { ok: false, error: "This run was already billed." };
    const periodStart = held?.periodStart ?? startOfCurrentBillingMonth(now);
    const plan = await getOrganizationPlan(tx, opts.organizationId);
    const [accountUsage] = await tx
      .select({
        total: sql<string>`coalesce(sum(${creditEntry.quotedNanos}), 0)`,
        included: sql<string>`coalesce(sum(${creditEntry.quotedNanos} + ${creditEntry.amountNanos}), 0)`,
      })
      .from(creditEntry)
      .where(
        and(
          eq(creditEntry.accountId, opts.organizationId),
          eq(creditEntry.meter, "ai"),
          eq(creditEntry.periodStart, periodStart),
          ne(creditEntry.id, id),
          sql`(${creditEntry.state} = 'settled' or (${creditEntry.state} = 'pending' and ${creditEntry.holdUntil} > ${now.toISOString()}::timestamptz))`,
        ),
      );
    const cap = (await getMeterSettings(tx, opts.organizationId)).aiNanos;
    if (
      cap != null &&
      BigInt(accountUsage?.total ?? 0) + opts.maximumNanos > BigInt(cap)
    )
      return { ok: false, error: "Organization AI limit reached." };
    const included =
      BigInt(plan.included.aiNanos) - BigInt(accountUsage?.included ?? 0);
    const overage = opts.maximumNanos - (included > 0n ? included : 0n);
    const reserved = overage > 0n ? overage : 0n;
    if (reserved > 0n) {
      const available = await getAvailablePrepaidBalanceNanos(
        tx,
        opts.organizationId,
        now,
      );
      const ownHold =
        held?.holdUntil && held.holdUntil > now ? -held.amountNanos : 0n;
      if (available + ownHold < reserved)
        return {
          ok: false,
          error:
            "There is not enough AI credit for this. Add prepaid credit in Settings → Billing.",
        };
    }
    const hold = {
      amountNanos: -reserved,
      quotedNanos: opts.maximumNanos,
      holdUntil: new Date(now.getTime() + AGENT_HOLD_MS),
    };
    await tx
      .insert(creditEntry)
      .values({
        ...hold,
        id,
        accountId: opts.organizationId,
        kind: "usage",
        state: "pending",
        meter: "ai",
        periodStart,
        units: 0n,
        includedUnits: 0n,
        userId: opts.userId,
        projectId: opts.projectId,
        runId: opts.runId,
        details: opts.rates,
      })
      .onConflictDoUpdate({ target: creditEntry.id, set: hold });
    return { ok: true };
  });
}

export async function settleAgentBudget(
  db: Db,
  organizationId: string,
  runId: string,
  usage: {
    inputTokens: number;
    outputTokens: number;
    costNanos: bigint;
    reported: boolean;
  },
  stripeClient?: RefillClient,
) {
  const chargedNanos = await db.transaction(async (tx) => {
    await lockOrganizationWallet(tx, organizationId);
    const id = `ai:${runId}`;
    const [hold] = await tx
      .select()
      .from(creditEntry)
      .where(
        and(
          eq(creditEntry.id, id),
          eq(creditEntry.accountId, organizationId),
          eq(creditEntry.state, "pending"),
        ),
      );
    if (!hold) return 0n;
    const included = (hold.quotedNanos ?? 0n) + hold.amountNanos;
    const excess = usage.costNanos - included;
    const charge = usage.reported && excess > 0n ? excess : 0n;
    await tx
      .update(creditEntry)
      .set({
        state: usage.reported ? "settled" : "failed",
        amountNanos: -charge,
        quotedNanos: usage.reported ? usage.costNanos : 0n,
        units: BigInt(usage.inputTokens + usage.outputTokens),
        includedUnits: 0n,
        holdUntil: null,
        details: {
          ...hold.details,
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          unsettled: undefined,
        },
      })
      .where(eq(creditEntry.id, id));
    return charge;
  });
  if (chargedNanos > 0n)
    await refillAfterCharge(db, organizationId, stripeClient);
}

const tokens = v.pipe(v.number(), v.safeInteger(), v.minValue(0));
const measuredUsage = v.variant("meter", [
  v.object({
    meter: v.literal("compile"),
    compileMs: v.number(),
    billable: v.boolean(),
    outcome: v.string(),
    queueWaitMs: v.optional(v.number()),
  }),
  v.object({
    meter: v.literal("ai"),
    inputTokens: tokens,
    outputTokens: tokens,
    reported: v.boolean(),
    costNanos: v.pipe(v.string(), v.digits()),
  }),
]);
export type MeasuredUsage = v.InferOutput<typeof measuredUsage>;

function settle(
  db: Db,
  id: string,
  organizationId: string,
  usage: MeasuredUsage,
  stripeClient?: RefillClient,
) {
  return usage.meter === "compile"
    ? settleCompileReservation(db, {
        ...usage,
        reservationId: id,
        organizationId,
        stripeClient,
      })
    : settleAgentBudget(
        db,
        organizationId,
        id.slice("ai:".length),
        { ...usage, costNanos: BigInt(usage.costNanos) },
        stripeClient,
      );
}

/**
 * Settles the hold of a finished run. When that fails, the hold keeps the
 * measured usage so that `settleOutstandingUsage` can charge it later.
 */
export async function settleUsage(
  db: Db,
  id: string,
  organizationId: string,
  usage: MeasuredUsage,
  stripeClient?: RefillClient,
) {
  try {
    await settle(db, id, organizationId, usage, stripeClient);
  } catch (cause) {
    console.error(
      "Usage settlement failed",
      { id, organizationId, usage },
      cause,
    );
    await db
      .update(creditEntry)
      .set({
        details: sql`coalesce(${creditEntry.details}, '{}'::jsonb) || ${JSON.stringify({ unsettled: usage })}::jsonb`,
      })
      .where(and(eq(creditEntry.id, id), eq(creditEntry.state, "pending")))
      .catch((error) => {
        console.error("Unsettled usage was not saved", id, error);
      });
  }
}

/** Retries failed settlements. A hold leaves the pending state once, so it is charged once. */
export async function settleOutstandingUsage(
  db: Db,
  stripeClient?: RefillClient,
) {
  const holds = await db
    .select({
      id: creditEntry.id,
      organizationId: creditEntry.accountId,
      details: creditEntry.details,
    })
    .from(creditEntry)
    .where(
      and(
        eq(creditEntry.kind, "usage"),
        eq(creditEntry.state, "pending"),
        sql`${creditEntry.details} ? 'unsettled'`,
      ),
    );
  for (const { id, organizationId, details } of holds)
    await settleUsage(
      db,
      id,
      organizationId,
      v.parse(measuredUsage, details?.unsettled),
      stripeClient,
    );
}
