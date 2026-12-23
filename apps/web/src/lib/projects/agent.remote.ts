import { command, getRequestEvent, query } from "$app/server";
import { error } from "@sveltejs/kit";
import { and, desc, eq } from "drizzle-orm";
import * as v from "valibot";

import { agentModes } from "#lib/projects/agent-settings.ts";
import { agentCatalog } from "#lib/server/agent/catalog.ts";
import { visibleThreads } from "#lib/server/agent/runs.ts";
import { aiRun, aiThread, user } from "#lib/server/db/schema.ts";
import { requireProject } from "#lib/server/projects/request.ts";
import { parseSettings } from "#lib/settings/settings.schema.ts";

const id = v.pipe(v.string(), v.uuid());
const thread = { projectId: id, threadId: id };

async function requireAgent(projectId: string) {
  const { locals } = await requireProject(projectId);
  if (!locals.user) error(401, "Sign in to use the agent");
  return { db: locals.db, userId: locals.user.id };
}

export const agentModels = query(async () => {
  if (!getRequestEvent().locals.user) error(401, "Unauthorized");
  return (await agentCatalog()).map(({ id, label }) => ({ value: id, label }));
});

/** What the person lets agents do, which follows them between projects. */
export const agentPreferences = query(async () => {
  const { locals } = getRequestEvent();
  if (!locals.user) error(401, "Unauthorized");
  const [row] = await locals.db
    .select({ settings: user.settings })
    .from(user)
    .where(eq(user.id, locals.user.id));
  const { access, permissions } = parseSettings(row?.settings).ai;
  return { access, permissions };
});

export const agentThreads = query(id, async (projectId) => {
  const { db, userId } = await requireAgent(projectId);
  const threads = await db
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

export const changeAgentThread = command(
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
  async (change) => {
    const { projectId, threadId } = change;
    const { db, userId } = await requireAgent(projectId);
    const owned = and(
      eq(aiThread.id, threadId),
      eq(aiThread.projectId, projectId),
      eq(aiThread.userId, userId),
    );
    const [existing] = await db
      .select({ id: aiThread.id })
      .from(aiThread)
      .where(owned);
    if (!existing) error(404, "Chat not found");

    if (change.action === "settings") {
      const { title, mode, visibility } = change;
      await db
        .update(aiThread)
        .set({ title, mode, visibility, updatedAt: new Date() })
        .where(owned);
    } else {
      const [running] = await db
        .select({ id: aiRun.id })
        .from(aiRun)
        .where(and(eq(aiRun.threadId, threadId), eq(aiRun.status, "running")));
      if (running) error(409, "Stop the run before deleting the chat");
      await db.delete(aiThread).where(owned);
    }
    await agentThreads(projectId).refresh();
  },
);
