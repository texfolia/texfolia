import type { Db } from "@texfolia/db";
import { aiMessage, aiThread, user } from "@texfolia/db/schema";
import { and, asc, desc, eq, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import * as v from "valibot";

import { AiError } from "./schema";
import {
  storedMessageSchema,
  threadActionSchema,
  type ThreadMode,
  threadPageSize,
} from "./threads";

export const threadOwner = (projectId: string, userId: string, id: string) =>
  and(
    eq(aiThread.projectId, projectId),
    eq(aiThread.userId, userId),
    eq(aiThread.id, id),
  );

export const threadVisible = (projectId: string, userId: string, id: string) =>
  and(
    eq(aiThread.projectId, projectId),
    eq(aiThread.id, id),
    or(eq(aiThread.userId, userId), eq(aiThread.visibility, "shared")),
  );

/** How long a claimed run lock is treated as active before crash expiry. */
export const activeRunLeaseMs = 6 * 60_000;

/** How many chats one user can keep in one project. */
const maxThreads = 200;
// The most one list request returns. Shared chats count too, so this is more
// than one person can keep.
const maxListedThreads = 1000;

function formatActiveRun(row: {
  activeRunId: string | null;
  activeRunAt: Date | null;
  activeRunBy: string | null;
  activeRunByName?: string | null;
}) {
  if (
    !row.activeRunId ||
    !row.activeRunAt ||
    Date.now() - row.activeRunAt.getTime() >= activeRunLeaseMs
  )
    return null;
  return {
    runId: row.activeRunId,
    startedBy: row.activeRunBy,
    startedByName: row.activeRunByName ?? null,
    startedAt: row.activeRunAt.toISOString(),
  };
}

/** The most recently used chats visible to this user, and whether there are more. */
export async function listAssistantThreads(
  db: Db,
  projectId: string,
  userId: string,
  limit = threadPageSize,
) {
  const count = Math.min(Math.max(1, Math.trunc(limit) || 1), maxListedThreads);
  const owner = alias(user, "thread_owner");
  const runner = alias(user, "thread_runner");
  const rows = await db
    .select({
      id: aiThread.id,
      title: aiThread.title,
      model: aiThread.model,
      visibility: aiThread.visibility,
      mode: aiThread.mode,
      ownerId: aiThread.userId,
      ownerName: owner.name,
      activeRunId: aiThread.activeRunId,
      activeRunAt: aiThread.activeRunAt,
      activeRunBy: aiThread.activeRunBy,
      activeRunByName: runner.name,
      updatedAt: aiThread.updatedAt,
    })
    .from(aiThread)
    .leftJoin(owner, eq(owner.id, aiThread.userId))
    .leftJoin(runner, eq(runner.id, aiThread.activeRunBy))
    .where(
      and(
        eq(aiThread.projectId, projectId),
        or(eq(aiThread.userId, userId), eq(aiThread.visibility, "shared")),
      ),
    )
    .orderBy(desc(aiThread.updatedAt), desc(aiThread.id))
    .limit(count + 1);
  const threads = rows.slice(0, count).map((row) => ({
    id: row.id,
    title: row.title,
    model: row.model,
    visibility: row.visibility,
    mode: row.mode,
    ownerId: row.ownerId,
    ownerName: row.ownerName,
    activeRun: formatActiveRun(row),
    updatedAt: row.updatedAt,
  }));
  return { threads, more: rows.length > count };
}

export async function readAssistantThread(
  db: Db,
  projectId: string,
  userId: string,
  id: string,
) {
  const owner = alias(user, "thread_owner");
  const runner = alias(user, "thread_runner");
  const [thread] = await db
    .select({
      id: aiThread.id,
      title: aiThread.title,
      model: aiThread.model,
      visibility: aiThread.visibility,
      mode: aiThread.mode,
      ownerId: aiThread.userId,
      ownerName: owner.name,
      activeRunId: aiThread.activeRunId,
      activeRunAt: aiThread.activeRunAt,
      activeRunBy: aiThread.activeRunBy,
      activeRunByName: runner.name,
      updatedAt: aiThread.updatedAt,
    })
    .from(aiThread)
    .leftJoin(owner, eq(owner.id, aiThread.userId))
    .leftJoin(runner, eq(runner.id, aiThread.activeRunBy))
    .where(threadVisible(projectId, userId, id));
  if (!thread) throw new AiError("Chat not found.", 404);
  const rows = await db
    .select()
    .from(aiMessage)
    .where(eq(aiMessage.threadId, thread.id))
    .orderBy(asc(aiMessage.position));
  return {
    thread: {
      id: thread.id,
      title: thread.title,
      model: thread.model,
      visibility: thread.visibility,
      mode: thread.mode,
      ownerId: thread.ownerId,
      ownerName: thread.ownerName,
      activeRun: formatActiveRun(thread),
      updatedAt: thread.updatedAt,
    },
    messages: rows.map((row) => v.parse(storedMessageSchema, row.message)),
  };
}

export async function manageAssistantThread(
  db: Db,
  projectId: string,
  userId: string,
  body: unknown,
  canWrite = true,
) {
  const parsed = v.safeParse(threadActionSchema, body);
  if (!parsed.success) throw new AiError("Choose a valid chat action.", 400);
  const action = parsed.output;
  if (action.kind === "create") {
    const requestedMode: ThreadMode =
      !canWrite && action.mode === "edit" ? "research" : action.mode;
    const thread = await db.transaction(async (tx) => {
      // Serializes one user's creations, so the count below holds.
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`ai_thread:${projectId}:${userId}`}, 0))`,
      );
      const count = await tx.$count(
        aiThread,
        and(eq(aiThread.projectId, projectId), eq(aiThread.userId, userId)),
      );
      if (count >= maxThreads)
        throw new AiError(
          `This project already has ${maxThreads} of your chats. Delete an old chat first.`,
          409,
        );
      const [created] = await tx
        .insert(aiThread)
        .values({
          projectId,
          userId,
          title: action.title,
          visibility: action.visibility,
          mode: requestedMode,
        })
        .returning();
      return created;
    });
    if (!thread) throw new AiError("Could not create chat.", 503);
    const [owner] = await db
      .select({ name: user.name })
      .from(user)
      .where(eq(user.id, userId));
    return {
      thread: {
        id: thread.id,
        title: thread.title,
        model: thread.model,
        visibility: thread.visibility,
        mode: thread.mode,
        ownerId: thread.userId,
        ownerName: owner?.name ?? null,
        activeRun: null,
        updatedAt: thread.updatedAt,
      },
      messages: [],
    };
  }
  return db.transaction(async (tx) => {
    const [thread] = await tx
      .select()
      .from(aiThread)
      .where(threadVisible(projectId, userId, action.id))
      .for("update");
    if (!thread) throw new AiError("Chat not found.", 404);
    const isOwner = thread.userId === userId;
    if (
      (action.kind === "delete" || action.kind === "visibility") &&
      !isOwner &&
      !canWrite
    )
      throw new AiError(
        "Only the chat owner or a project editor can make this change.",
        403,
      );
    if (action.kind === "mode" && action.mode === "edit" && !canWrite)
      throw new AiError(
        "Only project editors can switch a chat to edit mode.",
        403,
      );
    if (
      thread.activeRunId &&
      thread.activeRunAt &&
      Date.now() - thread.activeRunAt.getTime() < activeRunLeaseMs
    )
      throw new AiError(
        "Stop the active reply before changing this chat.",
        409,
      );
    if (action.kind === "delete")
      await tx.delete(aiThread).where(eq(aiThread.id, action.id));
    else
      await tx
        .update(aiThread)
        .set({
          ...(action.kind === "rename"
            ? { title: action.title }
            : action.kind === "model"
              ? { model: action.model }
              : action.kind === "visibility"
                ? { visibility: action.visibility }
                : { mode: action.mode }),
          updatedAt: new Date(),
        })
        .where(eq(aiThread.id, action.id));
    return { ok: true };
  });
}
