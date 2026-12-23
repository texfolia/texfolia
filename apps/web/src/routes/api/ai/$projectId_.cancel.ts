import { createFileRoute } from "@tanstack/react-router";
import { and, eq } from "drizzle-orm";
import * as v from "valibot";

import { RequestError } from "#lib/request-error.ts";
import { agentRuns } from "#lib/server/agent/runs.ts";
import { aiRun, aiThread } from "#lib/server/db/schema.ts";

const cancelSchema = v.object({ runId: v.string(), threadId: v.string() });

export const Route = createFileRoute("/api/ai/$projectId_/cancel")({
  server: {
    handlers: {
      /** Stops a run. The chat client calls this when its owner presses Stop. */
      POST: async ({ context, params, request }) => {
        if (!context.user) throw new RequestError(404, "Run not found");
        const body = v.safeParse(
          cancelSchema,
          await request.json().catch(() => null),
        );
        if (!body.success) throw new RequestError(400, "Valid run ID required");
        const { runId } = body.output;
        const [run] = await context.db
          .select({ threadId: aiRun.threadId })
          .from(aiRun)
          .innerJoin(aiThread, eq(aiThread.id, aiRun.threadId))
          .where(
            and(
              eq(aiRun.id, runId),
              eq(aiThread.projectId, params.projectId),
              eq(aiThread.userId, context.user.id),
            ),
          );
        if (!run) throw new RequestError(404, "Run not found");
        await (await agentRuns(run.threadId)).cancel(runId);
        return new Response(null, { status: 204 });
      },
    },
  },
});
