import { settleBilling } from "../../src/lib/server/billing/settlement.ts";
import { failLostBuilds } from "../../src/lib/server/compile.ts";
import { withDb } from "../../src/lib/server/db/index.ts";
import { collectGarbage } from "../../src/lib/server/projects/garbage.ts";
import { createS3Client } from "../../src/lib/server/storage.ts";

export { AgentRuns } from "../../src/lib/server/agent/agent-runs.ts";

/** Runs agents, and the hourly work that no request triggers. */
export default {
  async scheduled() {
    const s3 = createS3Client();
    const results = await Promise.allSettled([
      withDb(settleBilling),
      withDb(async (db) => {
        await failLostBuilds(db, s3);
        await collectGarbage(db, s3);
      }),
    ]);
    const failures = results.filter((result) => result.status === "rejected");
    if (failures.length)
      throw new AggregateError(
        failures.map(({ reason }) => reason),
        "Hourly maintenance failed",
      );
  },
} satisfies ExportedHandler;
