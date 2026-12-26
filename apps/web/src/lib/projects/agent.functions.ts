import { queryOptions } from "@tanstack/react-query";
import { createServerFn } from "@tanstack/react-start";
import { and, desc, eq } from "drizzle-orm";
import * as v from "valibot";

import { agentModes } from "#lib/projects/agent-settings.ts";
import { RequestError } from "#lib/request-error.ts";
import { agentCatalog } from "#lib/server/agent/catalog.ts";
import { listChanges, revertChanges } from "#lib/server/agent/changes.ts";
import { visibleThreads } from "#lib/server/agent/runs.ts";
import { aiRun, aiThread } from "#lib/server/db/schema.ts";
import { canWrite } from "#lib/server/projects/access.ts";
import { requireProject, requireUser } from "#lib/server/projects/request.ts";
import type { RequestContext } from "#lib/server/services.ts";

const id = v.pipe(v.string(), v.uuid());
const thread = { projectId: id, threadId: id };

/** The person using a project's agent, who has to be signed in. */
async function requireAgentUser(
  context: Pick<RequestContext, "db" | "user">,
  projectId: string,
) {
  await requireProject(context, projectId);
  return requireUser(context).id;
}

const getAgentModels = createServerFn().handler(async ({ context }) => {
  requireUser(context);
  return (await agentCatalog()).map(({ id, label }) => ({ value: id, label }));
});

export const agentModelsQuery = queryOptions({
  queryKey: ["agent", "models"],
  queryFn: ({ signal }) => getAgentModels({ signal }),
  staleTime: 5 * 60_000,
  retry: false,
});

const getAgentThreads = createServerFn()
  .validator(id)
  .handler(async ({ context, data: projectId }) => {
    const userId = await requireAgentUser(context, projectId);
    const threads = await context.db
      .select()
      .from(aiThread)
      .where(visibleThreads(projectId, userId))
      .orderBy(desc(aiThread.updatedAt))
      .limit(50);
    return threads.map((row) => ({
      id: row.id,
      title: row.title,
      model: row.model,
      mode: row.mode,
      visibility: row.visibility,
      owned: row.userId === userId,
    }));
  });

export const agentThreadsQuery = (projectId: string) =>
  queryOptions({
    queryKey: ["project", projectId, "agent-threads"],
    queryFn: ({ signal }) => getAgentThreads({ data: projectId, signal }),
  });

/** A chat, if it exists and the person can see it. */
async function findThread(
  context: RequestContext,
  projectId: string,
  threadId: string,
) {
  const userId = await requireAgentUser(context, projectId);
  const [found] = await context.db
    .select({ id: aiThread.id })
    .from(aiThread)
    .where(and(eq(aiThread.id, threadId), visibleThreads(projectId, userId)));
  return found;
}

const getAgentChanges = createServerFn()
  .validator(v.object(thread))
  .handler(async ({ context, data: { projectId, threadId } }) =>
    // A new chat is stored with its first message.
    (await findThread(context, projectId, threadId))
      ? listChanges(context.db, threadId)
      : [],
  );

/** The changes the agent made in a chat, and whether each was taken back. */
export const agentChangesQuery = (projectId: string, threadId: string) =>
  queryOptions({
    queryKey: ["project", projectId, "agent-changes", threadId],
    queryFn: ({ signal }) =>
      getAgentChanges({ data: { projectId, threadId }, signal }),
  });

export const revertAgentChanges = createServerFn({ method: "POST" })
  .validator(
    v.object({
      ...thread,
      changeIds: v.pipe(v.array(id), v.minLength(1), v.maxLength(1000)),
    }),
  )
  .handler(async ({ context, data: { projectId, threadId, changeIds } }) => {
    await requireProject(context, projectId, canWrite);
    if (!(await findThread(context, projectId, threadId)))
      throw new RequestError(404, "Chat not found");
    const reverted = await revertChanges(
      context,
      projectId,
      threadId,
      changeIds,
    );
    if (!reverted.ok) throw new RequestError(reverted.status, reverted.error);
  });

export const changeAgentThread = createServerFn({ method: "POST" })
  .validator(
    v.variant("action", [
      v.object({
        ...thread,
        action: v.literal("settings"),
        title: v.optional(
          v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(100)),
        ),
        mode: v.picklist(agentModes),
        visibility: v.picklist(["private", "shared"]),
      }),
      v.object({ ...thread, action: v.literal("delete") }),
    ]),
  )
  .handler(async ({ context, data: change }) => {
    const { db } = context;
    const { projectId, threadId } = change;
    const userId = await requireAgentUser(context, projectId);
    const owned = and(
      eq(aiThread.id, threadId),
      eq(aiThread.projectId, projectId),
      eq(aiThread.userId, userId),
    );
    const [existing] = await db
      .select({ id: aiThread.id })
      .from(aiThread)
      .where(owned);
    if (!existing) throw new RequestError(404, "Chat not found");

    if (change.action === "settings") {
      const { title, mode, visibility } = change;
      await db
        .update(aiThread)
        .set({ title, mode, visibility, updatedAt: new Date() })
        .where(owned);
      return;
    }
    const [running] = await db
      .select({ id: aiRun.id })
      .from(aiRun)
      .where(and(eq(aiRun.threadId, threadId), eq(aiRun.status, "running")));
    if (running)
      throw new RequestError(409, "Stop the run before deleting the chat");
    await db.delete(aiThread).where(owned);
  });
