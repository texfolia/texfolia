import type { Db } from "#/db";
import { compilePolicy, type Plan } from "#/features/builds/limits";
import { type Engine, EngineError, HttpError } from "#/features/builds/types";

import {
  msPerHour,
  type PrepaidPricing,
  scaleCost,
  unitRate,
} from "./prepaid-pricing";
import {
  billingPeriod,
  type BillingScope,
  reservePrepaidUsage,
  settlePrepaidUsage,
} from "./prepaid.server";
import { BillingError } from "./usage";

type WithDb = <T>(operation: (db: Db) => Promise<T>) => Promise<T>;

export async function compileBillingScope(
  db: Db,
  userId: string,
  projectId?: string,
): Promise<BillingScope> {
  const personal = { referenceId: userId, organization: false };
  if (!projectId) return personal;
  const project = await db.query.project.findFirst({
    where: { id: projectId },
    columns: { organizationId: true },
  });
  if (!project?.organizationId) return personal;
  const organization = {
    referenceId: project.organizationId,
    organization: true,
  };
  const [membership, period] = await Promise.all([
    db.query.member.findFirst({
      where: { userId, organizationId: organization.referenceId },
      columns: { id: true },
    }),
    billingPeriod(db, organization, new Date()),
  ]);
  return membership && period.plan === "team" ? organization : personal;
}

export async function prepaidCompileAdmission(
  db: Db,
  pricing: PrepaidPricing,
  request: { userId: string; plan: Plan; jobId: string; projectId?: string },
  checkOnly: boolean,
) {
  const scope = await compileBillingScope(
    db,
    request.userId,
    request.projectId,
  );
  const units = BigInt(compilePolicy(request.plan).timeoutMs);
  const rate = unitRate(
    pricing.compile.costPerHourUsd,
    pricing.compile.markupBps,
  );
  const id = `compile:${crypto.randomUUID()}`;
  const { units: allowed } = await db.transaction((tx) =>
    reservePrepaidUsage(
      tx,
      scope,
      pricing,
      {
        id,
        sourceId: request.jobId,
        meter: "compile",
        units,
        cost: scaleCost(rate, units, msPerHour),
        holdMs: Number(units) + 5 * 60_000,
      },
      { checkOnly },
    ),
  );
  return { id, timeoutMs: Number(allowed), rate };
}

export type CompileSettlement = { id: string; units: bigint; cost: bigint };

export function settleCompileUsage(
  db: Db,
  { id, units, cost }: CompileSettlement,
) {
  return db.transaction((tx) => settlePrepaidUsage(tx, id, units, cost));
}

export function withPrepaidCompile<Input>(
  engine: Engine<Input>,
  withDb: WithDb,
  pricing: PrepaidPricing,
  projectId?: string,
  settle: (usage: CompileSettlement, userId: string) => Promise<unknown> = (
    usage,
  ) => withDb((db) => settleCompileUsage(db, usage)),
): Engine<Input> {
  return async (input, context) => {
    const { userId, jobId, plan } = context;
    if (!userId) throw new HttpError(400, "Compile user is required");
    const reservation = await withDb((db) =>
      prepaidCompileAdmission(
        db,
        pricing,
        { userId, jobId, plan, projectId },
        false,
      ),
    ).catch((error: unknown) => {
      if (error instanceof BillingError)
        throw new HttpError(error.status, error.message);
      throw error;
    });
    let compileMs: number | null = null;
    try {
      const output = await engine(input, {
        ...context,
        timeoutMs: reservation.timeoutMs,
      });
      compileMs = output.timing.compileMs;
      return output;
    } catch (error) {
      if (error instanceof HttpError || error instanceof EngineError)
        compileMs = error.timing.compileMs;
      throw error;
    } finally {
      // The engine reports execution time separately from queue, transport,
      // and artifact work. A failed transport can have no execution telemetry.
      const units = BigInt(Math.max(0, Math.round(compileMs ?? 0)));
      await settle(
        {
          id: reservation.id,
          units,
          cost: scaleCost(reservation.rate, units, msPerHour),
        },
        userId,
      );
    }
  };
}
