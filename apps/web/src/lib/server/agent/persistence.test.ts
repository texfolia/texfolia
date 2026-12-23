import { afterAll, describe } from "bun:test";

import { defineAIPersistence } from "@tanstack/ai-persistence";
import { runPersistenceConformance } from "@tanstack/ai-persistence/testkit";
import { sql } from "drizzle-orm";

import { createDb, type Db } from "../db/index";
import { DATABASE_URL, runDbTests } from "../db/testing";
import { agentPersistence } from "./persistence";

const schema = `agent_conformance_${crypto.randomUUID().replaceAll("-", "")}`;

/**
 * TanStack AI's contract tests name threads freely and without a project, so
 * they run on copies of the tables that leave out those two constraints.
 */
async function scratchDb() {
  const db = await createDb(DATABASE_URL);
  await db.execute(sql.raw(`CREATE SCHEMA "${schema}"`));
  for (const table of [
    "ai_run",
    "ai_transcript",
    "ai_interrupt",
    "ai_metadata",
  ])
    await db.execute(
      sql.raw(`
        CREATE TABLE "${schema}"."${table}" (LIKE public."${table}" INCLUDING ALL);
        ALTER TABLE "${schema}"."${table}" ALTER COLUMN thread_id TYPE text;
      `),
    );
  await db.execute(sql.raw(`SET search_path TO "${schema}", public`));
  return db;
}

describe.skipIf(!runDbTests)("agent persistence", () => {
  let db: Db | undefined;

  afterAll(async () => {
    await db?.execute(sql.raw(`DROP SCHEMA "${schema}" CASCADE`));
    await db?.$client.end();
  });

  runPersistenceConformance(
    "Postgres",
    async () => {
      const connected = (db = await scratchDb());
      // Runs and transcripts name their thread. The rest belong to one thread.
      const { messages, runs, metadata } = agentPersistence(
        connected,
        "thread",
      ).stores;
      const threads = new Map<string, string>();
      const interruptsOf = (threadId: string) =>
        agentPersistence(connected, threadId).stores.interrupts;
      const interruptsById = (id: string) =>
        interruptsOf(threads.get(id) ?? "thread");
      return defineAIPersistence({
        stores: {
          messages,
          runs,
          metadata,
          interrupts: {
            create: (record) => {
              threads.set(record.interruptId, record.threadId);
              return interruptsOf(record.threadId).create(record);
            },
            resolve: (id, response) => interruptsById(id).resolve(id, response),
            cancel: (id) => interruptsById(id).cancel(id),
            get: (id) => interruptsById(id).get(id),
            list: (id) => interruptsOf(id).list(id),
            listPending: (id) => interruptsOf(id).listPending(id),
            listByRun: (id) => interruptsOf("").listByRun(id),
            listPendingByRun: (id) => interruptsOf("").listPendingByRun(id),
          },
        },
      });
    },
    {
      skip: ["activities", "generationRuns", "artifacts", "blobs", "log"],
      skipMethods: ["runs.listReclaimable", "runs.listByParentRun"],
      checks: ["messages.metadata", "runs.listByThread.state"],
    },
  );
});
