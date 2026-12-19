import { and, asc, eq, getColumns, gte, sql } from "drizzle-orm";

import type { Db } from "~/db";
import { aiThread, aiTurn } from "~/db/schema";
import { AiError, type AiModel } from "~/lib/agent/schema";
import type { StoredMessage } from "~/lib/agent/threads";

import {
  runningTurn,
  threadVisible,
  turnMessages,
} from "./agent-threads.server";

const maxThreadMessages = 1000;
// Opening a chat, and each reply in it, loads all of it.
const maxThreadBytes = 8 * 1024 * 1024;

export function claimTurn({
  db,
  projectId,
  userId,
  threadId,
  clientRunId,
  userMessage,
  modelOverride,
  chooseModel,
}: {
  db: Db;
  projectId: string;
  userId: string;
  threadId: string;
  clientRunId: string;
  userMessage: StoredMessage;
  modelOverride: string | undefined;
  chooseModel: (model: string | null) => AiModel;
}) {
  return db.transaction(async (tx) => {
    // Locks the chat, and reads whether a reply holds it, in one statement.
    const [thread] = await tx
      .select({
        ...getColumns(aiThread),
        running: sql<boolean>`exists (select 1 from ${aiTurn} where ${runningTurn})`,
        replayed: sql<boolean>`exists (select 1 from ${aiTurn} where ${aiTurn.threadId} = ${aiThread.id} and ${aiTurn.clientRunId} = ${clientRunId})`,
        bytes: sql<number>`(select coalesce(sum(octet_length(${aiTurn.prompt}::text) + coalesce(octet_length(${aiTurn.reply}::text), 0)), 0)::float8 from ${aiTurn} where ${aiTurn.threadId} = ${aiThread.id})`,
      })
      .from(aiThread)
      .where(threadVisible(projectId, userId, threadId))
      .for("update", { of: aiThread });
    if (!thread) throw new AiError("Chat not found.", 404);
    // Before the chat changes, so a replayed request cannot rewrite it.
    if (thread.replayed)
      throw new AiError(
        "This request already ran. Start a new message to continue.",
        409,
      );
    if (thread.running)
      throw new AiError("This chat already has a reply in progress.", 409);
    if (thread.bytes > maxThreadBytes)
      throw new AiError("This chat is full. Start a new chat.", 413);
    const turns = await tx
      .select({
        position: aiTurn.position,
        prompt: aiTurn.prompt,
        reply: aiTurn.reply,
      })
      .from(aiTurn)
      .where(eq(aiTurn.threadId, thread.id))
      .orderBy(asc(aiTurn.position));
    const chosen = chooseModel(thread.model);
    // Retrying a message replaces its turn and every later one.
    const retried = turns.findIndex(
      (turn) => (turn.prompt as { id?: string } | null)?.id === userMessage.id,
    );
    const kept = retried === -1 ? turns : turns.slice(0, retried);
    const history = [...turnMessages(kept), userMessage];
    if (history.length > maxThreadMessages)
      throw new AiError("This chat is full. Start a new chat.", 413);
    const position = kept.length ? kept.at(-1)!.position + 1 : 0;
    if (retried !== -1)
      await tx
        .delete(aiTurn)
        .where(
          and(eq(aiTurn.threadId, thread.id), gte(aiTurn.position, position)),
        );
    const [inserted] = await tx
      .insert(aiTurn)
      .values({
        threadId: thread.id,
        position,
        userId,
        clientRunId,
        model: chosen.id,
        prompt: userMessage,
      })
      .returning({ id: aiTurn.id });
    if (!inserted) throw new Error("Could not start the reply");
    const title =
      thread.title === "New chat"
        ? userMessage.parts
            .filter((part) => part.type === "text")
            .map((part) => part.content)
            .join(" ")
            .slice(0, 80)
        : thread.title;

    await tx
      .update(aiThread)
      .set({
        updatedAt: new Date(),
        title,
        model: modelOverride ?? thread.model,
      })
      .where(eq(aiThread.id, thread.id));
    return { run: inserted, model: chosen, history, mode: thread.mode };
  });
}

export type TurnOutcome = "succeeded" | "failed" | "aborted";

export function saveTurnReply(
  db: Db,
  { runId, threadId }: { runId: string; threadId: string },
  reply: StoredMessage[],
  outcome?: TurnOutcome,
) {
  return db.transaction(async (tx) => {
    const [owned] = await tx
      .update(aiTurn)
      .set({
        reply,
        ...(outcome ? { status: outcome, finishedAt: new Date() } : {}),
      })
      .where(and(eq(aiTurn.id, runId), eq(aiTurn.status, "running")))
      .returning({ id: aiTurn.id });
    if (owned)
      await tx
        .update(aiThread)
        .set({ updatedAt: new Date() })
        .where(eq(aiThread.id, threadId));
  });
}

export function releaseTurn(db: Db, turnId: string, outcome: TurnOutcome) {
  return db
    .update(aiTurn)
    .set({ status: outcome, finishedAt: new Date() })
    .where(and(eq(aiTurn.id, turnId), eq(aiTurn.status, "running")));
}
