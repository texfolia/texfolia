import { error } from "@sveltejs/kit";
import { and, eq } from "drizzle-orm";
import * as v from "valibot";

import { agentRuns } from "#lib/server/agent/runs.ts";
import { aiRun, aiThread } from "#lib/server/db/schema.ts";

import type { RequestHandler } from "./$types";

const cancelSchema = v.object({ runId: v.string(), threadId: v.string() });

/** Stops a run. The chat client calls this when its owner presses Stop. */
export const POST: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.user) error(404, "Run not found");
  const body = v.safeParse(
    cancelSchema,
    await request.json().catch(() => null),
  );
  if (!body.success) error(400, "Valid run ID required");
  const { runId } = body.output;
  const [run] = await locals.db
    .select({ threadId: aiRun.threadId })
    .from(aiRun)
    .innerJoin(aiThread, eq(aiThread.id, aiRun.threadId))
    .where(
      and(
        eq(aiRun.id, runId),
        eq(aiThread.projectId, params.projectId),
        eq(aiThread.userId, locals.user.id),
      ),
    );
  if (!run) error(404, "Run not found");
  await (await agentRuns(run.threadId)).cancel(runId);
  return new Response(null, { status: 204 });
};
