import type { UIMessage } from "@tanstack/ai";
import { and, asc, eq, or } from "drizzle-orm";

import { RUN_TIMEOUT_MS } from "#lib/server/agent/run.ts";
import type { Db } from "#lib/server/db/index.ts";
import { aiThread, aiTurn } from "#lib/server/db/schema.ts";

type Turn = typeof aiTurn.$inferSelect;

/** Runs that outlive their timeout lost their Worker and no longer block a thread. */
export function isRunning(turn: Pick<Turn, "status" | "createdAt">) {
  return (
    turn.status === "running" &&
    Date.now() - turn.createdAt.getTime() < RUN_TIMEOUT_MS + 5000
  );
}

export function visibleThreads(projectId: string, userId: string) {
  return and(
    eq(aiThread.projectId, projectId),
    or(eq(aiThread.userId, userId), eq(aiThread.visibility, "shared")),
  );
}

export async function visibleTurns(
  db: Db,
  projectId: string,
  userId: string,
  threadId: string,
) {
  const rows = await db
    .select({ turn: aiTurn })
    .from(aiTurn)
    .innerJoin(aiThread, eq(aiThread.id, aiTurn.threadId))
    .where(and(eq(aiThread.id, threadId), visibleThreads(projectId, userId)))
    .orderBy(asc(aiTurn.position));
  return rows.map(({ turn }) => turn);
}

/** The transcript in the shape `createChat({ persistence: true })` hydrates from. */
export function chatTranscript(turns: Turn[]) {
  const active = turns.findLast(isRunning);
  const messages = turns.flatMap((turn): UIMessage[] => {
    const user: UIMessage = {
      id: `${turn.id}:user`,
      role: "user",
      parts: [{ type: "text", content: turn.prompt.text }],
    };
    // The client replays the active reply from its durable stream.
    if (turn === active) return [user];
    const text =
      turn.reply?.text ||
      turn.reply?.error ||
      (turn.status === "succeeded" ? "" : "Run stopped.");
    return [
      user,
      {
        id: turn.id,
        role: "assistant",
        parts: [
          ...(turn.reply?.tools ?? []).flatMap(
            ({ id, name, result = "" }): UIMessage["parts"] => [
              {
                type: "tool-call",
                id,
                name,
                arguments: "",
                state: "input-complete",
              },
              {
                type: "tool-result",
                toolCallId: id,
                content: result,
                state: "complete",
              },
            ],
          ),
          { type: "text", content: text },
        ],
      },
    ];
  });
  return {
    messages,
    activeRun: active ? { runId: active.clientRunId } : null,
    interrupts: null,
  };
}
