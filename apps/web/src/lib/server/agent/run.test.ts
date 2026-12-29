import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";

import type { S3Client } from "@aws-sdk/client-s3";
import {
  memoryStream,
  type ModelMessage,
  resumeServerSentEventsResponse,
} from "@tanstack/ai";
import { and, eq } from "drizzle-orm";
import * as Y from "yjs";

import { agentCostNanos } from "#lib/billing/pricing.ts";
import {
  type AgentPermissions,
  agentPermissions,
  riskBasedPermissions,
} from "#lib/projects/agent-settings.ts";
import type { Services } from "#lib/server/services.ts";

import { planEdits, replaceText, undoEdits } from "../collaboration/doc";
import { createDb, type Db } from "../db/index";
import {
  aiInterrupt,
  aiRun,
  aiThread,
  creditEntry,
  member,
  organization,
  project,
  projectNode,
  subscription,
  user,
} from "../db/schema";
import { DATABASE_URL, runDbTests } from "../db/testing";
import { sha256Hex } from "../projects/access";
import type { AgentModel } from "./catalog";
import { callTool, readUntil, say, ScriptedModel, stepUsage } from "./testing";

/** Live documents by room name, with the calls of the collaboration Worker. */
const documents = new Map<string, Y.Doc>();
const text = (name: string) =>
  documents.get(name)!.getText("content").toString();
const current = async (name: string) => ({
  ok: true,
  text: text(name),
  revision: await sha256Hex(text(name)),
});
void mock.module("cloudflare:workers", () => ({
  DurableObject: class {},
  WorkerEntrypoint: class {},
  env: {},
  exports: {
    ProjectCollaboration: {
      idFromName: (name: string) => ({ name }),
      get: ({ name }: { name: string }) => ({
        setName: async () => {},
        fetch: async () => new Response(),
        announce: async () => {},
        read: () => current(name),
        edit: async (
          change: { edits: Parameters<typeof planEdits>[1] } | { text: string },
        ) => {
          const plan =
            "text" in change
              ? { ok: true as const, text: change.text, changes: [] }
              : planEdits(text(name), change.edits);
          if (!plan.ok) return { ok: false, status: 409, error: plan.error };
          const undo = undoEdits(text(name), plan.changes);
          replaceText(documents.get(name)!, plan.text);
          return { ...(await current(name)), undo };
        },
      }),
    },
  },
}));
const { admitRun, modelCallNanos } = await import("./admission");
const { settleAgentBudget } = await import("../billing/ledger");
const { loadUserUsageMeters } = await import("../usage");
const { listChanges, revertChanges } = await import("./changes");
const { abandonRun, openJournal, recoverRun, streamRun } =
  await import("./run");
const { agentPersistence } = await import("./persistence");

const model: AgentModel = {
  id: "@cf/test/scripted",
  label: "Scripted",
  pinned: false,
  contextLength: 100_000,
  outputLimit: 1000,
  rates: {
    inputNanosPerMillion: 1_200_000_000,
    outputNanosPerMillion: 2_400_000_000,
  },
};
const callCost = agentCostNanos(
  model.rates,
  stepUsage.promptTokens,
  stepUsage.completionTokens,
);
const edit = (toolCallId: string, oldText = "old") =>
  callTool(
    "edit_file",
    { path: "main.tex", edits: [{ oldText, newText: "new" }] },
    toolCallId,
  );

describe.skipIf(!runDbTests)("agent runs", () => {
  let db: Db;
  const userId = `agent-test-${crypto.randomUUID()}`;
  const organizationId = `agent-test-${crypto.randomUUID()}`;

  beforeAll(async () => {
    db = await createDb(DATABASE_URL);
    const now = new Date();
    await db.insert(user).values({
      id: userId,
      name: "Agent Owner",
      email: `${userId}@example.com`,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(organization).values({
      id: organizationId,
      name: "Agent test",
      slug: organizationId,
      createdAt: now,
    });
    await db.insert(subscription).values({
      id: crypto.randomUUID(),
      plan: "pro",
      referenceId: organizationId,
      status: "active",
    });
    await db.insert(member).values({
      id: crypto.randomUUID(),
      organizationId,
      userId,
      role: "owner",
      createdAt: now,
    });
  });

  afterAll(async () => {
    await db
      .delete(subscription)
      .where(eq(subscription.referenceId, organizationId));
    await db.delete(organization).where(eq(organization.id, organizationId));
    await db.delete(user).where(eq(user.id, userId));
    await db.$client.end();
  });

  /** A new project whose main.tex is open in the editor, and a new chat. */
  async function startChat() {
    const [created] = await db
      .insert(project)
      .values({ organizationId, name: crypto.randomUUID() })
      .returning();
    const projectId = created!.id;
    const [file] = await db
      .insert(projectNode)
      .values({
        projectId,
        name: "main.tex",
        kind: "text",
        draft: true,
        objectKey: "saved",
        sizeBytes: 5n,
      })
      .returning();
    const room = `${projectId}:${file!.id}`;
    const document = new Y.Doc();
    replaceText(document, "the old text");
    documents.set(room, document);

    const threadId = crypto.randomUUID();
    const start = async (
      adapter: ScriptedModel,
      input: {
        prompt?: string;
        resume?: { interruptId: string; approved: boolean };
        permissions?: AgentPermissions;
      } = {},
    ) => {
      const runId = `run-${crypto.randomUUID()}`;
      const run = await admitRun(
        db,
        {
          projectId,
          userId,
          params: {
            runId,
            threadId,
            messages: input.resume
              ? []
              : [{ role: "user", content: input.prompt ?? "Revise main.tex" }],
            forwardedProps: {
              permissions: input.permissions ?? riskBasedPermissions,
            },
            ...(input.resume && {
              resume: [
                {
                  interruptId: input.resume.interruptId,
                  status: "resolved",
                  payload: { approved: input.resume.approved },
                },
              ],
            }),
          } as unknown as Parameters<typeof admitRun>[1]["params"],
        },
        [model],
      );
      const journal = openJournal(run);
      // What the object's storage would hold if the Worker stopped.
      let stored = structuredClone(journal);
      const abortController = new AbortController();
      const { response, finished } = streamRun({
        run,
        services: { db, s3: {} as S3Client } as Services,
        adapter,
        log: memoryStream({ runId }),
        journal,
        saveJournal: async () => {
          stored = structuredClone(journal);
        },
        abortController,
      });
      return {
        runId,
        response,
        finished,
        abortController,
        stored: () => stored,
      };
    };

    return {
      projectId,
      threadId,
      start,
      text: () => text(room),
      write: (next: string) => replaceText(document, next),
      /** Starts a run and reads it to its end. */
      run: async (...args: Parameters<typeof start>) => {
        const run = await start(...args);
        const events = await run.response.text();
        await run.finished;
        return { ...run, events };
      },
      status: async (runId: string) =>
        (await db.select().from(aiRun).where(eq(aiRun.id, runId)))[0]?.status,
      pending: () =>
        db
          .select()
          .from(aiInterrupt)
          .where(
            and(
              eq(aiInterrupt.threadId, threadId),
              eq(aiInterrupt.status, "pending"),
            ),
          ),
      transcript: () =>
        agentPersistence(db, threadId).stores.messages.loadThread(threadId),
      charge: async (runId: string) =>
        (
          await db
            .select()
            .from(creditEntry)
            .where(eq(creditEntry.id, `ai:${runId}`))
        )[0],
    };
  }

  const toolResults = (messages: readonly ModelMessage[]) =>
    messages.flatMap(({ role, content }) =>
      role === "tool" ? [String(content)] : [],
    );

  test("an edit pauses the run until it is approved, and applies once", async () => {
    const chat = await startChat();
    const asking = new ScriptedModel([edit("call_0")]);
    const paused = await chat.run(asking);
    expect(asking.calls).toBe(1);
    expect(chat.text()).toBe("the old text");
    expect(await chat.status(paused.runId)).toBe("interrupted");
    const [approval] = await chat.pending();
    expect(approval?.payload).toMatchObject({ toolCallId: "call_0" });
    expect(await chat.charge(paused.runId)).toMatchObject({
      state: "settled",
      quotedNanos: callCost,
      holdUntil: null,
    });
    await expect(
      chat.start(new ScriptedModel([]), { prompt: "Something else" }),
    ).rejects.toMatchObject({ status: 409 });

    // Someone edits elsewhere in the file while the agent waits.
    chat.write("Intro: the old text");
    const answering = new ScriptedModel([say(["Done."])]);
    const answer = { interruptId: approval!.id, approved: true };
    const resumed = await chat.run(answering, { resume: answer });
    expect(chat.text()).toBe("Intro: the new text");
    expect(answering.calls).toBe(1);
    expect(await chat.status(resumed.runId)).toBe("completed");
    expect(await chat.status(paused.runId)).toBe("completed");
    expect(await chat.pending()).toEqual([]);
    expect(await chat.charge(resumed.runId)).toMatchObject({
      state: "settled",
      quotedNanos: callCost,
    });

    await expect(
      chat.start(new ScriptedModel([]), { resume: answer }),
    ).rejects.toMatchObject({ status: 409 });
    expect(chat.text()).toBe("Intro: the new text");
  });

  test("the agent is told which of its changes were taken back", async () => {
    const chat = await startChat();
    const permissions = agentPermissions({
      access: "full",
      permissions: riskBasedPermissions,
    });
    await chat.run(new ScriptedModel([edit("call_0"), say(["Done."])]), {
      permissions,
    });
    const [change] = await listChanges(db, chat.threadId);
    expect(change).toMatchObject({ path: "main.tex", reverted: false });
    expect(JSON.stringify(await chat.transcript())).toContain(change!.id);
    const services = { db, s3: {} as S3Client };
    await revertChanges(services, chat.projectId, chat.threadId, [change!.id]);
    expect(chat.text()).toBe("the old text");

    const next = new ScriptedModel([say(["Understood."])]);
    await chat.run(next, { prompt: "Thanks" });
    expect(JSON.stringify(next.requests[0]!.systemPrompts)).toContain(
      "taken back in main.tex",
    );
  });

  test("a rejected edit does not run, and the agent is told", async () => {
    const chat = await startChat();
    await chat.run(new ScriptedModel([edit("call_0")]));
    const [approval] = await chat.pending();
    const answering = new ScriptedModel([say(["Understood."])]);
    await chat.run(answering, {
      resume: { interruptId: approval!.id, approved: false },
    });
    expect(chat.text()).toBe("the old text");
    expect(answering.requests[0]?.messages.at(-1)?.role).toBe("tool");
  });

  test("an approved edit whose passage is gone reports a conflict", async () => {
    const chat = await startChat();
    await chat.run(new ScriptedModel([edit("call_0")]));
    const [approval] = await chat.pending();
    chat.write("someone rewrote this");
    const answering = new ScriptedModel([say(["It changed."])]);
    await chat.run(answering, {
      resume: { interruptId: approval!.id, approved: true },
    });
    expect(chat.text()).toBe("someone rewrote this");
    expect(
      toolResults(answering.requests[0]!.messages as ModelMessage[]).join(),
    ).toContain("no longer contains");
  });

  test("a model that numbers its calls from zero can ask again", async () => {
    const chat = await startChat();
    for (const oldText of ["old", "text"]) {
      await chat.run(new ScriptedModel([edit("call_0", oldText)]));
      const [approval] = await chat.pending();
      expect(approval).toBeDefined();
      await chat.run(new ScriptedModel([say(["Done."])]), {
        resume: { interruptId: approval!.id, approved: true },
      });
    }
    expect(chat.text()).toBe("the new new");
  });

  test("access settings decide what the agent is offered", async () => {
    const chat = await startChat();
    const full = new ScriptedModel([edit("call_0"), say(["Done."])]);
    await chat.run(full, {
      permissions: agentPermissions({
        access: "full",
        permissions: riskBasedPermissions,
      }),
    });
    expect(full.calls).toBe(2);
    expect(chat.text()).toBe("the new text");

    const reading = new ScriptedModel([say(["Looks good."])]);
    await chat.run(reading, {
      permissions: agentPermissions({
        access: "read-only",
        permissions: riskBasedPermissions,
      }),
    });
    const offered = reading.requests[0]!.tools!.map(({ name }) => name);
    expect(offered).toContain("read_file");
    expect(offered).not.toContain("edit_file");
    expect(offered).not.toContain("git_sync");
  });

  test("a chat remembers its whole conversation", async () => {
    const chat = await startChat();
    const long = "x".repeat(10_000);
    for (let turn = 0; turn < 14; turn++)
      await chat.run(new ScriptedModel([say([`Answer ${turn}`])]), {
        prompt: turn === 0 ? long : `Question ${turn}`,
      });
    const last = new ScriptedModel([say(["Yes."])]);
    await chat.run(last, { prompt: "Do you remember?" });
    expect(last.requests[0]!.messages).toHaveLength(29);
    expect(JSON.stringify(last.requests[0]!.messages)).toContain(long);
  });

  test("a run outlives its reader, and a new one follows the same run", async () => {
    const chat = await startChat();
    const left = Promise.withResolvers<void>();
    const adapter = new ScriptedModel([
      say(["Hello", " again"], (piece) =>
        piece === 1 ? left.promise : Promise.resolve(),
      ),
    ]);
    const run = await chat.start(adapter);
    const { lastEventId, leave } = await readUntil(run.response, "Hello");
    await leave();

    const rejoined = resumeServerSentEventsResponse({
      adapter: memoryStream({ runId: run.runId, offset: lastEventId }),
    }).text();
    left.resolve();
    const rest = await rejoined;
    await run.finished;
    expect(rest).toContain(" again");
    expect(rest).not.toContain('"Hello"');
    expect(adapter.calls).toBe(1);
    expect(await chat.status(run.runId)).toBe("completed");
    expect(await chat.charge(run.runId)).toMatchObject({
      state: "settled",
      quotedNanos: callCost,
    });
    expect(JSON.stringify(await chat.transcript())).toContain("Hello again");
  });

  test("stopping a run aborts the model, keeps its text and releases its hold", async () => {
    const chat = await startChat();
    const adapter = new ScriptedModel([
      // Without the abort, the second piece would never come.
      say(["Partial", " never"], async (piece, signal) => {
        if (piece === 1)
          await new Promise((resolve) =>
            signal.addEventListener("abort", resolve),
          );
      }),
    ]);
    const run = await chat.start(adapter);
    await readUntil(run.response, "Partial");
    run.abortController.abort();
    await run.finished;
    expect(await chat.status(run.runId)).toBe("aborted");
    expect(await chat.charge(run.runId)).toMatchObject({
      state: "failed",
      amountNanos: 0n,
      quotedNanos: 0n,
      holdUntil: null,
    });
    expect(JSON.stringify(await chat.transcript())).toContain("Partial");
  });

  test("stopping a run that waits for approval leaves the chat usable", async () => {
    const chat = await startChat();
    const paused = await chat.run(new ScriptedModel([edit("call_0")]));
    await abandonRun(db, paused.runId);
    expect(await chat.status(paused.runId)).toBe("aborted");
    expect(await chat.pending()).toEqual([]);
    const next = new ScriptedModel([say(["Hi."])]);
    await chat.run(next, { prompt: "Never mind" });
    expect(
      toolResults(next.requests[0]!.messages as ModelMessage[]).join(),
    ).toContain("It did not run");
    expect(chat.text()).toBe("the old text");
  });

  test("a run whose Worker stopped is ended and charged, and not run again", async () => {
    const chat = await startChat();
    const hang = Promise.withResolvers<void>();
    const adapter = new ScriptedModel([
      edit("call_0"),
      say(["Never"], () => hang.promise),
    ]);
    const lost = await chat.start(adapter, {
      permissions: agentPermissions({
        access: "full",
        permissions: riskBasedPermissions,
      }),
    });
    void lost.response.text().catch(() => {});
    while (adapter.calls < 2) await Bun.sleep(5);

    // The object that starts next only has what was stored.
    const log = memoryStream({ runId: lost.runId });
    await recoverRun(db, lost.stored(), log);
    await recoverRun(db, lost.stored(), log);
    expect(await chat.status(lost.runId)).toBe("failed");
    expect(await chat.charge(lost.runId)).toMatchObject({
      state: "settled",
      quotedNanos: callCost,
    });
    expect(chat.text()).toBe("the new text");

    const next = new ScriptedModel([say(["Continuing."])]);
    await chat.run(next, { prompt: "Go on" });
    expect(
      toolResults(next.requests[0]!.messages as ModelMessage[]),
    ).toHaveLength(1);
    expect(chat.text()).toBe("the new text");
    hang.resolve();
    await lost.finished.catch(() => {});
  });

  test("a run without allowance for another step stops", async () => {
    const chat = await startChat();
    const costly: AgentModel = {
      ...model,
      rates: {
        inputNanosPerMillion: 10 ** 15,
        outputNanosPerMillion: 10 ** 15,
      },
    };
    await expect(
      admitRun(
        db,
        {
          projectId: (
            await db
              .insert(project)
              .values({ organizationId, name: "Costly" })
              .returning()
          )[0]!.id,
          userId,
          params: {
            runId: `run-${crypto.randomUUID()}`,
            threadId: crypto.randomUUID(),
            messages: [{ role: "user", content: "Hi" }],
            forwardedProps: { permissions: riskBasedPermissions },
          } as unknown as Parameters<typeof admitRun>[1]["params"],
        },
        [costly],
      ),
    ).rejects.toMatchObject({ status: 402 });
    expect(await chat.pending()).toEqual([]);
  });

  test("the Free plan runs the agent on prepaid credit alone", async () => {
    const free = `agent-free-${crypto.randomUUID()}`;
    const now = new Date();
    await db
      .insert(organization)
      .values({ id: free, name: "Free", slug: free, createdAt: now });
    try {
      await db.insert(member).values({
        id: crypto.randomUUID(),
        organizationId: free,
        userId,
        role: "owner",
        createdAt: now,
      });
      const [created] = await db
        .insert(project)
        .values({ organizationId: free, name: "Free" })
        .returning();
      const start = (runId: string) =>
        admitRun(
          db,
          {
            projectId: created!.id,
            userId,
            params: {
              runId,
              threadId: crypto.randomUUID(),
              messages: [{ role: "user", content: "Hi" }],
              forwardedProps: { permissions: riskBasedPermissions },
            } as unknown as Parameters<typeof admitRun>[1]["params"],
          },
          [model],
        );
      await expect(start(`run-${crypto.randomUUID()}`)).rejects.toMatchObject({
        status: 402,
        message: expect.stringContaining("Add prepaid credit"),
      });
      const credit = 100_000_000_000n;
      await db.insert(creditEntry).values({
        id: `top-up:${free}`,
        accountId: free,
        kind: "top_up",
        amountNanos: credit,
      });
      const runId = `run-${crypto.randomUUID()}`;
      await start(runId);
      const [hold] = await db
        .select()
        .from(creditEntry)
        .where(eq(creditEntry.id, `ai:${runId}`));
      expect(hold!.amountNanos).toBe(-modelCallNanos(model));
      const aiMeter = async () =>
        (await loadUserUsageMeters(db, userId, free)).find(
          ({ id }) => id === "ai",
        )!;
      await settleAgentBudget(db, free, runId, {
        inputTokens: 1,
        outputTokens: 1,
        costNanos: 10_000_000_000n,
        reported: true,
      });
      expect((await aiMeter()).detail).toBe("$10.00 of $100.00");
    } finally {
      await db.delete(organization).where(eq(organization.id, free));
    }
  });

  test("another person cannot use the chat", async () => {
    const chat = await startChat();
    await chat.run(new ScriptedModel([say(["Hi."])]));
    const [thread] = await db
      .select()
      .from(aiThread)
      .where(eq(aiThread.id, chat.threadId));
    await expect(
      admitRun(
        db,
        {
          projectId: thread!.projectId,
          userId: "someone-else",
          params: {
            runId: `run-${crypto.randomUUID()}`,
            threadId: chat.threadId,
            messages: [{ role: "user", content: "Hi" }],
            forwardedProps: { permissions: riskBasedPermissions },
          } as unknown as Parameters<typeof admitRun>[1]["params"],
        },
        [model],
      ),
    ).rejects.toMatchObject({ status: 404 });
  });
});
