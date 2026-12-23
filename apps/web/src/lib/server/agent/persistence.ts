import {
  defineAIPersistence,
  type InterruptRecord,
  type RunRecord,
} from "@tanstack/ai-persistence";
import { and, asc, desc, eq, ne, type SQL } from "drizzle-orm";

import type { Db, Transaction } from "#lib/server/db/index.ts";
import {
  aiInterrupt,
  aiMetadata,
  aiRun,
  aiTranscript,
} from "#lib/server/db/schema.ts";

function toRun(row: typeof aiRun.$inferSelect): RunRecord {
  return {
    runId: row.id,
    threadId: row.threadId,
    status: row.status,
    startedAt: row.startedAt.getTime(),
    finishedAt: row.finishedAt?.getTime(),
    ...(row.error !== null && {
      error: {
        message: row.error,
        code: row.errorCode ?? undefined,
      },
    }),
    usage: row.usage ?? undefined,
    cancelRequested: row.cancelRequested ?? undefined,
    parentRunId: row.parentRunId ?? undefined,
  };
}

function toInterrupt(row: typeof aiInterrupt.$inferSelect): InterruptRecord {
  return {
    interruptId: row.id,
    runId: row.runId,
    threadId: row.threadId,
    status: row.status,
    requestedAt: row.requestedAt.getTime(),
    payload: row.payload,
    resolvedAt: row.resolvedAt?.getTime(),
    response: row.response ?? undefined,
  };
}

/**
 * TanStack AI's Drizzle recipe for one thread. Interrupts are named after tool
 * calls, which some models number from zero, so they are looked up per thread.
 */
export function agentPersistence(db: Db | Transaction, threadId: string) {
  const findRun = async (id: string) => {
    const [row] = await db.select().from(aiRun).where(eq(aiRun.id, id));
    return row ? toRun(row) : null;
  };
  const interrupt = (id: string) =>
    and(eq(aiInterrupt.threadId, threadId), eq(aiInterrupt.id, id));
  const listInterrupts = async (where: SQL | undefined) =>
    (
      await db
        .select()
        .from(aiInterrupt)
        .where(where)
        .orderBy(asc(aiInterrupt.requestedAt))
    ).map(toInterrupt);
  const metadata = (namespace: string, key: string) =>
    and(
      eq(aiMetadata.threadId, threadId),
      eq(aiMetadata.namespace, namespace),
      eq(aiMetadata.key, key),
    );

  return defineAIPersistence({
    stores: {
      messages: {
        async loadThread(id) {
          const [row] = await db
            .select({ messages: aiTranscript.messages })
            .from(aiTranscript)
            .where(eq(aiTranscript.threadId, id));
          return row?.messages ?? [];
        },
        async saveThread(id, messages) {
          await db
            .insert(aiTranscript)
            .values({ threadId: id, messages })
            .onConflictDoUpdate({
              target: aiTranscript.threadId,
              set: { messages, updatedAt: new Date() },
            });
        },
      },
      runs: {
        get: findRun,
        async createOrResume({ runId, startedAt, status, ...run }) {
          await db
            .insert(aiRun)
            .values({
              id: runId,
              threadId: run.threadId,
              parentRunId: run.parentRunId,
              status,
              startedAt: new Date(startedAt),
            })
            .onConflictDoNothing({ target: aiRun.id });
          const stored = await findRun(runId);
          if (!stored) throw new Error(`Run ${runId} was not saved`);
          return stored;
        },
        async update(runId, patch) {
          const set: Partial<typeof aiRun.$inferInsert> = {
            status: patch.status,
            finishedAt:
              patch.finishedAt === undefined
                ? undefined
                : new Date(patch.finishedAt),
            usage: patch.usage,
            // A later error without a code must not keep an earlier code.
            ...(patch.error && {
              error: patch.error.message,
              errorCode: patch.error.code ?? null,
            }),
            ...("cancelRequested" in patch && {
              cancelRequested: patch.cancelRequested ?? null,
            }),
          };
          if (Object.values(set).every((value) => value === undefined)) return;
          await db.update(aiRun).set(set).where(eq(aiRun.id, runId));
        },
        async findActiveRun(id) {
          const [row] = await db
            .select()
            .from(aiRun)
            .where(and(eq(aiRun.threadId, id), eq(aiRun.status, "running")))
            .orderBy(desc(aiRun.startedAt))
            .limit(1);
          return row ? toRun(row) : null;
        },
        async listByThread(id) {
          const rows = await db
            .select()
            .from(aiRun)
            .where(eq(aiRun.threadId, id))
            .orderBy(asc(aiRun.startedAt));
          return rows.map(toRun);
        },
      },
      interrupts: {
        async create(record) {
          await db
            .insert(aiInterrupt)
            .values({
              threadId: record.threadId,
              id: record.interruptId,
              runId: record.runId,
              payload: record.payload,
              response: record.response,
              requestedAt: new Date(record.requestedAt),
            })
            .onConflictDoUpdate({
              target: [aiInterrupt.threadId, aiInterrupt.id],
              set: {
                runId: record.runId,
                payload: record.payload,
                response: null,
                status: "pending",
                requestedAt: new Date(record.requestedAt),
                resolvedAt: null,
              },
              // A later run may number its calls from zero again.
              setWhere: ne(aiInterrupt.runId, record.runId),
            });
        },
        async resolve(id, response) {
          await db
            .update(aiInterrupt)
            .set({ status: "resolved", response, resolvedAt: new Date() })
            .where(interrupt(id));
        },
        async cancel(id) {
          await db
            .update(aiInterrupt)
            .set({ status: "cancelled", resolvedAt: new Date() })
            .where(interrupt(id));
        },
        async get(id) {
          const [row] = await db
            .select()
            .from(aiInterrupt)
            .where(interrupt(id));
          return row ? toInterrupt(row) : null;
        },
        list: (id) => listInterrupts(eq(aiInterrupt.threadId, id)),
        listPending: (id) =>
          listInterrupts(
            and(
              eq(aiInterrupt.threadId, id),
              eq(aiInterrupt.status, "pending"),
            ),
          ),
        listByRun: (runId) => listInterrupts(eq(aiInterrupt.runId, runId)),
        listPendingByRun: (runId) =>
          listInterrupts(
            and(
              eq(aiInterrupt.runId, runId),
              eq(aiInterrupt.status, "pending"),
            ),
          ),
      },
      metadata: {
        async get(namespace, key) {
          const [row] = await db
            .select({ value: aiMetadata.value })
            .from(aiMetadata)
            .where(metadata(namespace, key));
          return row?.value ?? null;
        },
        async set(namespace, key, value) {
          if (value == null)
            throw new TypeError(`Delete ${namespace}/${key} to clear it`);
          await db
            .insert(aiMetadata)
            .values({ threadId, namespace, key, value })
            .onConflictDoUpdate({
              target: [
                aiMetadata.threadId,
                aiMetadata.namespace,
                aiMetadata.key,
              ],
              set: { value },
            });
        },
        async delete(namespace, key) {
          await db.delete(aiMetadata).where(metadata(namespace, key));
        },
      },
    },
  });
}
