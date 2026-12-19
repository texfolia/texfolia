import {
  type CompileSettlement,
  prepaidCompileAdmission,
  settleCompileUsage,
} from "~/data/prepaid-compile.server";
import type { Db } from "~/db";
import { type Engine, EngineError, HttpError } from "~/lib/builds/types";

import { msPerHour, scaleCost } from "../../lib/billing/prepaid-pricing";
import { BillingError } from "../../lib/billing/usage";

type WithDb = <T>(operation: (db: Db) => Promise<T>) => Promise<T>;

export function withPrepaidCompile<Input>(
  engine: Engine<Input>,
  withDb: WithDb,
  projectId?: string,
  settle: (usage: CompileSettlement, userId: string) => Promise<unknown> = (
    usage,
  ) => withDb((db) => settleCompileUsage(db, usage)),
): Engine<Input> {
  return async (input, context) => {
    const { userId, jobId, plan } = context;
    if (!userId) throw new HttpError(400, "Compile user is required");
    const reservation = await withDb((db) =>
      prepaidCompileAdmission(db, { userId, jobId, plan, projectId }, false),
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
