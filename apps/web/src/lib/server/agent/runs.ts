import { and, eq, inArray, or } from "drizzle-orm";

import type { AgentRuns } from "#lib/server/agent/agent-runs.ts";
import type { Db } from "#lib/server/db/index.ts";
import { aiRun, aiThread } from "#lib/server/db/schema.ts";

/** Who asks for a run, as authenticated by the web Worker. */
export type AgentIdentity = { projectId: string; userId: string };

/** The object that runs the agent of a chat, in the runtime Worker. */
export async function agentRuns(threadId: string) {
  const { env } = await import("cloudflare:workers");
  // The binding names a class in another Worker, so its type is not inferred.
  const runs = env.AGENTS as unknown as DurableObjectNamespace<AgentRuns>;
  return runs.get(runs.idFromName(threadId));
}

export async function startAgentRun(
  request: Request,
  threadId: string,
  identity: AgentIdentity,
) {
  const response = await (await agentRuns(threadId)).start(request, identity);
  // The hooks add headers, which this response does not allow.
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
