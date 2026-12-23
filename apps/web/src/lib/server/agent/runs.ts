import { and, eq, inArray, or } from "drizzle-orm";

import type { Db } from "#lib/server/db/index.ts";
import { aiRun, aiThread } from "#lib/server/db/schema.ts";

/** Who asks for a run, as authenticated by the request handler. */
export type AgentIdentity = { projectId: string; userId: string };

/** The object that runs the agent of a chat. */
export async function agentRuns(threadId: string) {
  const { exports } = await import("cloudflare:workers");
  return exports.AgentRuns.getByName(threadId);
}

export async function startAgentRun(
  request: Request,
  threadId: string,
  identity: AgentIdentity,
) {
  const response = await (await agentRuns(threadId)).start(request, identity);
  // Middleware adds headers, which this response does not allow.
  return new Response(response.body, response);
}

export function visibleThreads(projectId: string, userId: string) {
  return and(
    eq(aiThread.projectId, projectId),
    or(eq(aiThread.userId, userId), eq(aiThread.visibility, "shared")),
  );
}

/** Has the agents at work in these projects check their owner's access again. */
export async function revokeAgentRuns(db: Db, projectIds: string[]) {
  if (!projectIds.length) return;
  const running = await db
    .selectDistinct({ threadId: aiRun.threadId })
    .from(aiRun)
    .innerJoin(aiThread, eq(aiThread.id, aiRun.threadId))
    .where(
      and(inArray(aiThread.projectId, projectIds), eq(aiRun.status, "running")),
    );
  await Promise.all(
    running.map(async ({ threadId }) =>
      (await agentRuns(threadId)).accessChanged(),
    ),
  );
}
