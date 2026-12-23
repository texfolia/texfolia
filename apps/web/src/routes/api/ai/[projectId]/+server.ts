import { error } from "@sveltejs/kit";
import {
  resolveResumeRunId,
  resumeServerSentEventsResponse,
} from "@tanstack/ai";
import { reconstructChat } from "@tanstack/ai-persistence";
import { and, eq, sql } from "drizzle-orm";
import * as v from "valibot";

import { runIdSchema } from "#lib/server/agent/admission.ts";
import { runLog } from "#lib/server/agent/durability.ts";
import { agentPersistence } from "#lib/server/agent/persistence.ts";
import { startAgentRun, visibleThreads } from "#lib/server/agent/runs.ts";
import { aiRun, aiThread } from "#lib/server/db/schema.ts";
import { resolveProjectAccess } from "#lib/server/projects/access.ts";

import type { RequestEvent, RequestHandler } from "./$types";

const uuid = v.pipe(v.string(), v.uuid());

async function authorize({ locals, params }: RequestEvent) {
  const { user, db } = locals;
  if (!user || !(await resolveProjectAccess(db, params.projectId, user.id)))
    error(404, "Project not found");
  return user.id;
}

/** Follows a run from where the reader left off. Nothing is run again. */
async function followRun(event: RequestEvent, userId: string, runId: string) {
  const { locals, params, request } = event;
  if (!v.is(runIdSchema, runId)) error(400, "Valid run ID required");
  const [run] = await locals.db
    .select({ threadId: aiRun.threadId })
    .from(aiRun)
    .innerJoin(aiThread, eq(aiThread.id, aiRun.threadId))
    .where(and(eq(aiRun.id, runId), visibleThreads(params.projectId, userId)));
  if (!run) error(404, "Run not found");
  return resumeServerSentEventsResponse({
    adapter: runLog(request, locals.bindings!.DURABLE_STREAMS, run.threadId),
  });
}

/** Rejoins a run in progress, or loads a chat to show. */
export const GET: RequestHandler = async (event) => {
  const userId = await authorize(event);
  const runId = resolveResumeRunId(event.request);
  if (runId) return followRun(event, userId, runId);

  const { locals, params, request, url } = event;
  const threadId = url.searchParams.get("threadId");
  if (!v.is(uuid, threadId)) error(400, "Valid thread ID required");
  return reconstructChat(agentPersistence(locals.db, threadId), request, {
    authorize: async (id) => {
      const [thread] = await locals.db
        .select({
          visible: sql<boolean>`${visibleThreads(params.projectId, userId)}`,
        })
        .from(aiThread)
        .where(eq(aiThread.id, id));
      // The client names a chat before its first message creates it.
      return thread?.visible ?? true;
    },
  });
};

/** Starts a run in the agent runtime and streams it back. */
export const POST: RequestHandler = async (event) => {
  const userId = await authorize(event);
  const { params, request } = event;
  if (request.headers.has("Last-Event-ID"))
    return followRun(event, userId, resolveResumeRunId(request) ?? "");
  const body: unknown = await request
    .clone()
    .json()
    .catch(() => null);
  const target = v.safeParse(v.object({ threadId: uuid }), body);
  if (!target.success) error(400, "Valid thread ID required");
  return startAgentRun(request, target.output.threadId, {
    projectId: params.projectId,
    userId,
  });
};
