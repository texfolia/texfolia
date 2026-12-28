import handler from "@tanstack/react-start/server-entry";

import { settleBilling } from "#lib/server/billing/settlement.ts";
import { collaborate } from "#lib/server/collaboration/connect.ts";
import { deleteOldBuilds, failLostBuilds } from "#lib/server/compile.ts";
import { withDb } from "#lib/server/db/index.ts";
import { collectGarbage } from "#lib/server/projects/garbage.ts";
import { createS3Client } from "#lib/server/storage.ts";

export { StreamObject } from "@durable-streams/server-cloudflare";
export { AgentRuns } from "#lib/server/agent/agent-runs.ts";
export { ProjectCollaboration } from "#lib/server/collaboration/room.ts";

export default {
  async fetch(request) {
    // A server route's response cannot carry an accepted WebSocket.
    return (await collaborate(request)) ?? handler.fetch(request);
  },

  /** The hourly work that no request triggers. */
  async scheduled() {
    const s3 = createS3Client();
    const results = await Promise.allSettled([
      withDb(settleBilling),
      withDb(async (db) => {
        await failLostBuilds(db, s3);
        await deleteOldBuilds(db);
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
