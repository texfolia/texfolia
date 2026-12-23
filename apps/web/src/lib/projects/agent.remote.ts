import { command, getRequestEvent, query } from "$app/server";
import { error } from "@sveltejs/kit";
import { and, desc, eq, sql } from "drizzle-orm";
import * as v from "valibot";

import { agentCatalog } from "#lib/server/agent/catalog.ts";
import {
  isRunning,
  visibleThreads,
  visibleTurns,
} from "#lib/server/agent/threads.ts";
import { notifyCollaborationExternalWrite } from "#lib/server/collaboration.ts";
import { aiThread, aiTurn } from "#lib/server/db/schema.ts";
import { canWrite } from "#lib/server/projects/access.ts";
import { requireProject } from "#lib/server/projects/request.ts";
import { writeProjectFileByPath } from "#lib/server/projects/tree.ts";

import { projectWorkspace } from "./workspace.remote.ts";

const id = v.pipe(v.string(), v.uuid());
const thread = { projectId: id, threadId: id };

async function requireAgent(projectId: string) {
  const { locals, access } = await requireProject(projectId);
  if (!locals.user) error(401, "Sign in to use the agent");
  return { locals, access, userId: locals.user.id };
}

export const agentModels = query(async () => {
  if (!getRequestEvent().locals.user) error(401, "Unauthorized");
  return (await agentCatalog()).map(({ id, label }) => ({ value: id, label }));
});

export const agentThreads = query(id, async (projectId) => {
  const { locals, userId } = await requireAgent(projectId);
  const threads = await locals.db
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

/** PostgreSQL holds the approval state of each edit the agent proposed. */
export const agentProposals = query(
  v.object(thread),
  async ({ projectId, threadId }) => {
    const { locals, userId } = await requireAgent(projectId);
    const turns = await visibleTurns(locals.db, projectId, userId, threadId);
    return turns.flatMap((turn) => turn.reply?.proposals ?? []);
  },
);

export const changeAgentThread = command(
  v.variant("action", [
    v.object({
      ...thread,
      action: v.literal("settings"),
      title: v.optional(
        v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(100)),
      ),
      mode: v.picklist(["edit", "research", "review"]),
      visibility: v.picklist(["private", "shared"]),
    }),
    v.object({ ...thread, action: v.literal("cancel") }),
    v.object({ ...thread, action: v.literal("delete") }),
  ]),
  async (change) => {
    const { projectId, threadId } = change;
    const {
      locals: { db },
      userId,
    } = await requireAgent(projectId);
    const owned = and(
      eq(aiThread.id, threadId),
      eq(aiThread.projectId, projectId),
      eq(aiThread.userId, userId),
    );
    const [existing] = await db.select().from(aiThread).where(owned);
    if (!existing) error(404, "Chat not found");

    if (change.action === "settings") {
      await db
        .update(aiThread)
        .set({
          title: change.title,
          mode: change.mode,
          visibility: change.visibility,
          updatedAt: new Date(),
        })
        .where(owned);
    } else if (change.action === "cancel") {
      await db
        .update(aiTurn)
        .set({ status: "aborted", finishedAt: new Date() })
        .where(
          and(eq(aiTurn.threadId, threadId), eq(aiTurn.status, "running")),
        );
    } else {
      const turns = await visibleTurns(db, projectId, userId, threadId);
      if (turns.some(isRunning))
        error(409, "Stop the run before deleting the chat");
      await db.delete(aiThread).where(owned);
    }
    await agentThreads(projectId).refresh();
  },
);

export const decideAgentProposal = command(
  v.object({ ...thread, proposalId: id, accept: v.boolean() }),
  async ({ projectId, threadId, proposalId, accept }) => {
    const { locals, access, userId } = await requireAgent(projectId);
    if (!canWrite(access.role)) error(403, "Write access required");
    const written = await locals.db.transaction(async (tx) => {
      const [row] = await tx
        .select({ turn: aiTurn })
        .from(aiTurn)
        .innerJoin(aiThread, eq(aiThread.id, aiTurn.threadId))
        .where(
          and(
            eq(aiThread.id, threadId),
            eq(aiThread.projectId, projectId),
            eq(aiThread.userId, userId),
            sql`${aiTurn.reply} -> 'proposals' @> ${JSON.stringify([{ id: proposalId }])}::jsonb`,
          ),
        )
        .for("update", { of: aiTurn });
      const reply = row?.turn.reply;
      const proposal = reply?.proposals.find((item) => item.id === proposalId);
      if (
        !row ||
        !reply ||
        proposal?.status !== "pending" ||
        row.turn.status === "running"
      )
        error(409, "Proposal is unavailable");

      const saved =
        accept &&
        (await writeProjectFileByPath(
          tx,
          locals.s3,
          projectId,
          proposal.path,
          proposal.content,
          { expectedObjectKey: proposal.revision },
        ));
      if (saved && !saved.ok) error(saved.status, saved.error);
      proposal.status = accept ? "accepted" : "rejected";
      await tx.update(aiTurn).set({ reply }).where(eq(aiTurn.id, row.turn.id));
      return saved && { nodeId: saved.nodeId, text: proposal.content };
    });
    if (written) {
      await notifyCollaborationExternalWrite(
        locals.bindings,
        projectId,
        written.nodeId,
        written.text,
      );
      await projectWorkspace(projectId).refresh();
    }
    await agentProposals({ projectId, threadId }).refresh();
  },
);
