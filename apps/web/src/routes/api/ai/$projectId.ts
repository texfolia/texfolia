import {
  resolveResumeRunId,
  resumeServerSentEventsResponse,
} from "@tanstack/ai";
import { reconstructChat } from "@tanstack/ai-persistence";
import { createFileRoute } from "@tanstack/react-router";
import { and, eq, sql } from "drizzle-orm";
import * as v from "valibot";

import { RequestError } from "#lib/request-error.ts";
import { runIdSchema } from "#lib/server/agent/admission.ts";
import { runLog } from "#lib/server/agent/durability.ts";
import { agentPersistence } from "#lib/server/agent/persistence.ts";
import { startAgentRun, visibleThreads } from "#lib/server/agent/runs.ts";
import type { Db } from "#lib/server/db/index.ts";
import { aiRun, aiThread } from "#lib/server/db/schema.ts";
import { resolveProjectAccess } from "#lib/server/projects/access.ts";
import type { RequestContext } from "#lib/server/services.ts";

const uuid = v.pipe(v.string(), v.uuid());

async function authorize({ db, user }: RequestContext, projectId: string) {
  if (!user || !(await resolveProjectAccess(db, projectId, user.id)))
    throw new RequestError(404, "Project not found");
  return user.id;
}

/** Follows a run from where the reader left off. Nothing is run again. */
async function followRun(
  db: Db,
  request: Request,
  { projectId, userId }: { projectId: string; userId: string },
  runId: string,
) {
  if (!v.is(runIdSchema, runId))
    throw new RequestError(400, "Valid run ID required");
  const [run] = await db
    .select({ threadId: aiRun.threadId })
    .from(aiRun)
    .innerJoin(aiThread, eq(aiThread.id, aiRun.threadId))
    .where(and(eq(aiRun.id, runId), visibleThreads(projectId, userId)));
  if (!run) throw new RequestError(404, "Run not found");
  return resumeServerSentEventsResponse({
    adapter: runLog(request, run.threadId),
  });
}

export const Route = createFileRoute("/api/ai/$projectId")({
  server: {
    handlers: {
      /** Rejoins a run in progress, or loads a chat to show. */
      GET: async ({ context, params: { projectId }, request }) => {
        const userId = await authorize(context, projectId);
        const runId = resolveResumeRunId(request);
        if (runId)
          return followRun(context.db, request, { projectId, userId }, runId);

        const threadId = new URL(request.url).searchParams.get("threadId");
        if (!v.is(uuid, threadId))
          throw new RequestError(400, "Valid thread ID required");
        return reconstructChat(
          agentPersistence(context.db, threadId),
          request,
          {
            authorize: async (id) => {
              const [thread] = await context.db
                .select({
                  visible: sql<boolean>`${visibleThreads(projectId, userId)}`,
                })
                .from(aiThread)
                .where(eq(aiThread.id, id));
              // The client names a chat before its first message creates it.
              return thread?.visible ?? true;
            },
          },
        );
      },

      /** Starts a run in the chat's Durable Object and streams it back. */
      POST: async ({ context, params: { projectId }, request }) => {
        const userId = await authorize(context, projectId);
        if (request.headers.has("Last-Event-ID"))
          return followRun(
            context.db,
            request,
            { projectId, userId },
            resolveResumeRunId(request) ?? "",
          );
        const body: unknown = await request
          .clone()
          .json()
          .catch(() => null);
        const target = v.safeParse(v.object({ threadId: uuid }), body);
        if (!target.success)
          throw new RequestError(400, "Valid thread ID required");
        return startAgentRun(request, target.output.threadId, {
          projectId,
          userId,
        });
      },
    },
  },
});
