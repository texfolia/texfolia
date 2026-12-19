import { and, asc, desc, eq, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import * as v from "valibot";

import type { Db } from "~/db";
import { aiThread, aiTurn, user } from "~/db/schema";
import { AiError } from "~/lib/agent/schema";
import {
  storedMessageSchema,
  threadActionSchema,
  type ThreadMode,
  threadPageSize,
} from "~/lib/agent/threads";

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

/** A chat's messages: each turn's prompt, then its reply. */
export function turnMessages(turns: { prompt: unknown; reply: unknown }[]) {
  return turns.flatMap((turn) =>
    [turn.prompt, ...((turn.reply as unknown[] | null) ?? [])].map((message) =>
      v.parse(storedMessageSchema, message),
    ),
  );
}

/** How many chats one user can keep in one project. */
const maxThreads = 200;
// The most one list request returns. Shared chats count too, so this is more
// than one person can keep.
const maxListedThreads = 1000;

/** A chat's running turn while its lease lasts: it holds the chat. */
export const runningTurn = and(
  eq(aiTurn.threadId, aiThread.id),
  eq(aiTurn.status, "running"),
  sql`${aiTurn.createdAt} > now() - ${activeRunLeaseMs} * interval '1 millisecond'`,
);

type ActiveRunRow = {
  runId: string;
  startedBy: string | null;
  startedByName: string | null;
  startedAt: string;
};

// The chat's active run, read beside the chat in the same statement.
const activeRun = sql<ActiveRunRow | null>`(
  select json_build_object(
    'runId', ${aiTurn.clientRunId},
    'startedBy', ${aiTurn.userId},
    'startedByName', (select ${user.name} from ${user} where ${user.id} = ${aiTurn.userId}),
    'startedAt', ${aiTurn.createdAt}
  ) from ${aiTurn} where ${runningTurn}
  order by ${aiTurn.position} desc limit 1
)`;

function formatActiveRun(run: ActiveRunRow | null) {
  return run && { ...run, startedAt: new Date(run.startedAt).toISOString() };
}

/** The most recently used chats visible to this user, and whether there are more. */
export async function listAgentThreads(
  db: Db,
  projectId: string,
  userId: string,
  limit = threadPageSize,
) {
  const count = Math.min(Math.max(1, Math.trunc(limit) || 1), maxListedThreads);
  const owner = alias(user, "thread_owner");
  const rows = await db
    .select({
      id: aiThread.id,
      title: aiThread.title,
      model: aiThread.model,
      visibility: aiThread.visibility,
      mode: aiThread.mode,
      ownerId: aiThread.userId,
      ownerName: owner.name,
      activeRun,
      updatedAt: aiThread.updatedAt,
    })
    .from(aiThread)
    .leftJoin(owner, eq(owner.id, aiThread.userId))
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
    activeRun: formatActiveRun(row.activeRun),
    updatedAt: row.updatedAt,
  }));
  return { threads, more: rows.length > count };
}

export async function readAgentThread(
  db: Db,
  projectId: string,
  userId: string,
  id: string,
) {
  const owner = alias(user, "thread_owner");
  const [thread] = await db
    .select({
      id: aiThread.id,
      title: aiThread.title,
      model: aiThread.model,
      visibility: aiThread.visibility,
      mode: aiThread.mode,
      ownerId: aiThread.userId,
      ownerName: owner.name,
      activeRun,
      updatedAt: aiThread.updatedAt,
    })
    .from(aiThread)
    .leftJoin(owner, eq(owner.id, aiThread.userId))
    .where(threadVisible(projectId, userId, id));
  if (!thread) throw new AiError("Chat not found.", 404);
  const turns = await db
    .select({ prompt: aiTurn.prompt, reply: aiTurn.reply })
    .from(aiTurn)
    .where(eq(aiTurn.threadId, thread.id))
    .orderBy(asc(aiTurn.position));
  return {
    thread: {
      id: thread.id,
      title: thread.title,
      model: thread.model,
      visibility: thread.visibility,
      mode: thread.mode,
      ownerId: thread.ownerId,
      ownerName: thread.ownerName,
      activeRun: formatActiveRun(thread.activeRun),
      updatedAt: thread.updatedAt,
    },
    messages: turnMessages(turns),
  };
}

export async function manageAgentThread(
  db: Db,
  projectId: string,
  userId: string,
  body: unknown,
  canWrite = true,
  canReview = canWrite,
) {
  const parsed = v.safeParse(threadActionSchema, body);
  if (!parsed.success) throw new AiError("Choose a valid chat action.", 400);
  const action = parsed.output;
  if (action.kind === "create") {
    const requestedMode: ThreadMode =
      !canWrite && action.mode === "edit"
        ? canReview
          ? "review"
          : "research"
        : action.mode;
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
      .select({
        userId: aiThread.userId,
        running: sql<boolean>`exists (select 1 from ${aiTurn} where ${runningTurn})`,
      })
      .from(aiThread)
      .where(threadVisible(projectId, userId, action.id))
      .for("update", { of: aiThread });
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
    if (thread.running)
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
