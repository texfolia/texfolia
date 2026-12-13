import * as v from "valibot";

import { compileLimitMessage } from "#/features/billing/plan-limit-messages";
import { compileRollingWindowMs, planLimits } from "#/features/billing/plans";
import { BillingError } from "#/features/billing/usage";
import type { planSchema } from "#/features/compile/telemetry-schema";

import type { RejectedBuild } from "./submission";
import { EngineError, HttpError } from "./types";
import type { Engine } from "./types";

export type Plan = v.InferOutput<typeof planSchema>;
export const compileUserSchema = v.pipe(
  v.string(),
  v.minLength(1),
  v.maxLength(256),
);
export const rollingWindowMs = compileRollingWindowMs;
export const isPaid = (plan: Plan) => plan === "pro" || plan === "team";
// Paid compiles wait less when containers are scarce: they queue ahead, and
// Free compiles yield one short arbitration window before they claim.
export function compilePolicy(plan: Plan) {
  const limits = planLimits[plan === "unknown" ? "free" : plan];
  return { ...limits.compile, timeoutMs: limits.compileTimeoutMs };
}

const usageSchema = v.object({
  completed: v.array(v.object({ at: v.number(), ms: v.number() })),
  reserved: v.array(
    v.object({ id: v.string(), until: v.number(), ms: v.number() }),
  ),
});
type Admission = { allowed: true } | { allowed: false; retryAfter: number };
/** Compile time held for one build until it finishes or is released. */
export type CompileReservation = { id: string; timeoutMs: number };
type Reservation =
  | ({ allowed: true } & CompileReservation)
  | { allowed: false; retryAfter: number };
/**
 * One user's allowance. `start` checks it and reserves a build's time in one
 * call; `finish` charges what the build used, or releases one that never ran.
 */
export interface CompileUsage {
  check(plan: Plan): Promise<Admission>;
  start(plan: Plan): Promise<Reservation>;
  finish(id: string, compileMs: number): Promise<void>;
}

// Each adapter calls these synchronous transitions on one user's durable state.
export class CompileUsageCore {
  constructor(
    private storage: {
      read: () => string | null;
      write: (value: string) => void;
    },
    private now = Date.now,
  ) {}

  private load() {
    const saved = this.storage.read();
    const state = saved
      ? v.parse(usageSchema, JSON.parse(saved))
      : { completed: [], reserved: [] };
    const now = this.now();
    // A crashed attempt keeps its reserved cost; it ages out without a midnight reset.
    for (const run of state.reserved) {
      if (run.until <= now) this.record(state, run.until, run.ms);
    }
    state.reserved = state.reserved.filter((run) => run.until > now);
    state.completed = state.completed.filter(
      (run) => run.at > now - rollingWindowMs,
    );
    return state;
  }

  private record(
    state: v.InferOutput<typeof usageSchema>,
    at: number,
    ms: number,
  ) {
    if (ms === 0) return;
    // Round up to a second so storage stays bounded without expiring work early.
    const bucket = Math.ceil(at / 1000) * 1000;
    const existing = state.completed.find((run) => run.at === bucket);
    if (existing) existing.ms += ms;
    else state.completed.push({ at: bucket, ms });
  }

  private allowance(state: v.InferOutput<typeof usageSchema>, plan: Plan) {
    return (
      compilePolicy(plan).fairUseMs -
      state.completed.reduce((sum, run) => sum + run.ms, 0) -
      state.reserved.reduce((sum, run) => sum + run.ms, 0)
    );
  }

  private retryAfter(state: v.InferOutput<typeof usageSchema>) {
    const next = Math.min(
      ...state.completed.map((run) => run.at + rollingWindowMs),
      ...state.reserved.map((run) => run.until),
    );
    return Math.max(1, Math.ceil((next - this.now()) / 1000));
  }

  // Expired entries are dropped again by every load, so reads need not write.
  check(plan: Plan): Admission {
    const state = this.load();
    return this.allowance(state, plan) > 0
      ? { allowed: true }
      : { allowed: false, retryAfter: this.retryAfter(state) };
  }

  start(plan: Plan): Reservation {
    const state = this.load();
    const remaining = this.allowance(state, plan);
    if (remaining <= 0)
      return { allowed: false, retryAfter: this.retryAfter(state) };
    const timeoutMs = Math.max(
      1,
      Math.min(compilePolicy(plan).timeoutMs, Math.floor(remaining)),
    );
    const id = crypto.randomUUID();
    state.reserved.push({
      id,
      ms: timeoutMs,
      until: this.now() + timeoutMs + 300_000,
    });
    this.storage.write(JSON.stringify(state));
    return { allowed: true, id, timeoutMs };
  }

  finish(id: string, compileMs: number) {
    const state = this.load();
    const run = state.reserved.find((run) => run.id === id);
    if (!run) return;
    state.reserved = state.reserved.filter((run) => run.id !== id);
    this.record(state, this.now(), Math.min(run.ms, Math.max(0, compileMs)));
    this.storage.write(JSON.stringify(state));
  }
}

function fairUseError(userId: string, plan: Plan, retryAfter: number) {
  console.info({
    event: "compile_fair_use_hit",
    telemetryVersion: 1,
    userId,
    plan,
    retryAfter,
  });
  return new HttpError(
    429,
    compileLimitMessage(
      "You've been compiling frequently. Please try again in a little while.",
      plan === "unknown" ? "free" : plan,
    ),
    "",
    undefined,
    retryAfter,
  );
}

export function withCompileUsage<Input>(
  engine: Engine<Input>,
  usageFor: (userId: string) => CompileUsage,
  waitUntil?: (task: Promise<unknown>) => void,
): Engine<Input> {
  return async (project, context) => {
    if (!context.userId) throw new HttpError(400, "Compile user is required");
    const usage = usageFor(context.userId);
    // A build's first attempt runs on the time its admission reserved.
    const reservation = context.reservation
      ? { allowed: true as const, ...context.reservation }
      : await usage.start(context.plan);
    if (!reservation.allowed)
      throw fairUseError(context.userId, context.plan, reservation.retryAfter);
    const started = performance.now();
    let chargedMs = 0;
    try {
      const output = await engine(project, {
        ...context,
        timeoutMs: reservation.timeoutMs,
      });
      chargedMs = output.timing.compileMs ?? performance.now() - started;
      return output;
    } catch (error) {
      const compileMs =
        error instanceof HttpError || error instanceof EngineError
          ? error.timing.compileMs
          : null;
      // Without engine timing, elapsed time stands in for a cancelled build or a
      // document that failed. Anything else is our failure and costs nothing.
      const used =
        context.signal?.aborted ||
        (error instanceof HttpError && [408, 422].includes(error.status));
      chargedMs = compileMs ?? (used ? performance.now() - started : 0);
      throw error;
    } finally {
      const finished = usage
        .finish(reservation.id, chargedMs)
        .catch((error: unknown) => {
          console.error("Compile usage finish failed", {
            userId: context.userId,
            reservationId: reservation.id,
            error,
          });
        });
      if (waitUntil) waitUntil(finished);
      else await finished;
    }
  };
}

/**
 * Admits a submission with one call to the user's allowance. With `reserve`,
 * that call also reserves the build's time, so the build starts without
 * another; it runs on the reservation or releases it. A project that is
 * already building only checks: the superseded build still holds its time
 * until it stops, which would shrink or refuse the new one's.
 */
export async function checkCompileAdmission(
  { userId, plan }: { userId?: string; plan: Plan },
  limiter: { limit(options: { key: string }): Promise<{ success: boolean }> },
  usageFor: (userId: string) => CompileUsage,
  reserve = false,
  checkPrepaid?: "at-execution" | ((userId: string) => Promise<unknown>),
): Promise<RejectedBuild | { ok: true; reservation?: CompileReservation }> {
  const parsed = v.safeParse(compileUserSchema, userId);
  if (!parsed.success)
    return { ok: false, status: 400, error: "Compile user is required" };
  if (
    compilePolicy(plan).submissionRateLimited &&
    !(await limiter.limit({ key: parsed.output })).success
  )
    return {
      ok: false,
      status: 429,
      error: compileLimitMessage(
        "You're compiling quickly. Please try again in a few seconds.",
        plan === "unknown" ? "free" : plan,
      ),
      retryAfter: 10,
    };
  if (checkPrepaid === "at-execution") return { ok: true };
  if (checkPrepaid) {
    try {
      await checkPrepaid(parsed.output);
      return { ok: true };
    } catch (error) {
      if (!(error instanceof BillingError)) throw error;
      return { ok: false, status: error.status, error: error.message };
    }
  }
  const usage = usageFor(parsed.output);
  let admission: Admission;
  if (reserve) {
    const reservation = await usage.start(plan);
    if (reservation.allowed)
      return {
        ok: true,
        reservation: { id: reservation.id, timeoutMs: reservation.timeoutMs },
      };
    admission = reservation;
  } else admission = await usage.check(plan);
  if (admission.allowed) return { ok: true };
  const error = fairUseError(parsed.output, plan, admission.retryAfter);
  return {
    ok: false,
    status: 429,
    error: error.message,
    retryAfter: admission.retryAfter,
  };
}
