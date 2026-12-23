import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";

import type { S3Client } from "@aws-sdk/client-s3";
import { EventType, type StreamChunk, type TextOptions } from "@tanstack/ai";
import { BaseTextAdapter } from "@tanstack/ai/adapters";
import { eq } from "drizzle-orm";

import {
  getAvailablePrepaidBalanceNanos,
  reserveAgentBudget,
} from "../billing/ledger";
import { agentCostNanos, freeLimits } from "../billing/pricing";
import { createDb, type Db } from "../db/index";
import {
  aiThread,
  aiTurn,
  creditEntry,
  member,
  organization,
  project,
  projectNode,
  user,
} from "../db/schema";
import { DATABASE_URL, runDbTests } from "../db/testing";

// SvelteKit and the Workers runtime provide these outside bun test.
void mock.module("$app/env/private", () => ({}));
void mock.module("cloudflare:workers", () => ({ env: {} }));
const { decideProposal } = await import("./proposals");
const { runProjectAgent } = await import("./run");

const usage = { promptTokens: 1000, completionTokens: 500, totalTokens: 1500 };
const rates = {
  inputNanosPerMillion: 1_200_000_000,
  outputNanosPerMillion: 2_400_000_000,
};
const callCost = agentCostNanos(
  rates,
  usage.promptTokens,
  usage.completionTokens,
);

/** Replies in process with one scripted step per model call. */
class ScriptedModel extends BaseTextAdapter<
  string,
  Record<string, unknown>,
  readonly ["text"],
  never
> {
  readonly name = "scripted";
  calls = 0;

  constructor(
    private steps: ((options: TextOptions) => AsyncIterable<StreamChunk>)[],
  ) {
    super({}, "scripted");
  }

  chatStream(options: TextOptions) {
    const step = this.steps[this.calls++];
    if (!step) throw new Error("The run called the model too many times");
    return step(options);
  }

  structuredOutput(): never {
    throw new Error("The agent does not use structured output");
  }
}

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
    await db.insert(member).values({
      id: crypto.randomUUID(),
      organizationId,
      userId,
      role: "owner",
      createdAt: now,
    });
  });

  afterAll(async () => {
    await db.delete(organization).where(eq(organization.id, organizationId));
    await db.delete(user).where(eq(user.id, userId));
    await db.$client.end();
  });

  /** Starts a turn on a new project whose main.tex is at `revision-1`. */
  async function startTurn() {
    const [{ id: projectId }] = await db
      .insert(project)
      .values({ organizationId, name: crypto.randomUUID() })
      .returning();
    const [file] = await db
      .insert(projectNode)
      .values({
        projectId,
        name: "main.tex",
        kind: "text",
        objectKey: "revision-1",
        sizeBytes: 5n,
      })
      .returning();
    const [thread] = await db
      .insert(aiThread)
      .values({ projectId, userId })
      .returning();
    const [turn] = await db
      .insert(aiTurn)
      .values({
        threadId: thread.id,
        userId,
        model: "scripted",
        clientRunId: "run-1",
        position: 1,
        prompt: {
          text: "Revise main.tex",
          editPolicy: "ask",
          permissionMode: "custom",
          allowBuild: false,
          allowReview: false,
          allowGit: false,
        },
      })
      .returning();
    expect(
      await reserveAgentBudget(db, {
        organizationId,
        userId,
        projectId,
        turnId: turn.id,
        maximumNanos: 5n * callCost,
        rates,
      }),
    ).toBe(true);

    const saved: unknown[] = [];
    const locals = {
      db,
      s3: {
        send: async ({ input }: { input: { Body: Uint8Array } }) => {
          saved.push(new TextDecoder().decode(input.Body));
        },
      } as unknown as S3Client,
    } as App.Locals;
    return {
      saved,
      run: (adapter: ScriptedModel) =>
        runProjectAgent({
          locals,
          adapter,
          projectId,
          organizationId,
          userId,
          threadId: thread.id,
          turnId: turn.id,
          runId: turn.clientRunId,
          outputLimit: 1000,
          rates,
          messages: [{ role: "user", content: turn.prompt.text }],
          editPolicy: "ask",
          mode: "edit",
          allowBuild: false,
          allowReview: false,
          allowGit: false,
        }),
      decide: (proposalId: string, accept: boolean, as = userId) =>
        decideProposal(locals, {
          projectId,
          threadId: thread.id,
          userId: as,
          proposalId,
          accept,
        }),
      // What the Stop button does.
      cancel: () =>
        db
          .update(aiTurn)
          .set({ status: "aborted" })
          .where(eq(aiTurn.id, turn.id)),
      changeFile: () =>
        db
          .update(projectNode)
          .set({ objectKey: "revision-2" })
          .where(eq(projectNode.id, file.id)),
      turn: async () =>
        (await db.select().from(aiTurn).where(eq(aiTurn.id, turn.id)))[0],
      file: async () =>
        (
          await db.select().from(projectNode).where(eq(projectNode.id, file.id))
        )[0],
      charge: async () =>
        (
          await db
            .select()
            .from(creditEntry)
            .where(eq(creditEntry.id, `ai:${turn.id}`))
        )[0],
    };
  }

  async function* proposeEdit({ threadId, runId = "" }: TextOptions) {
    const toolCallId = crypto.randomUUID();
    yield { type: EventType.RUN_STARTED, threadId, runId } as const;
    yield {
      type: EventType.TOOL_CALL_START,
      toolCallId,
      toolCallName: "replace_file",
    } as const;
    yield {
      type: EventType.TOOL_CALL_ARGS,
      toolCallId,
      delta: JSON.stringify({
        path: "main.tex",
        revision: "revision-1",
        content: "Revised",
        summary: "Revise the text",
      }),
    } as const;
    yield { type: EventType.TOOL_CALL_END, toolCallId } as const;
    yield {
      type: EventType.RUN_FINISHED,
      threadId,
      runId,
      finishReason: "tool_calls",
      usage,
    } as const;
  }

  async function* reply({ threadId, runId = "" }: TextOptions) {
    const messageId = crypto.randomUUID();
    yield { type: EventType.RUN_STARTED, threadId, runId } as const;
    yield {
      type: EventType.TEXT_MESSAGE_START,
      messageId,
      role: "assistant",
    } as const;
    yield {
      type: EventType.TEXT_MESSAGE_CONTENT,
      messageId,
      delta: "Please review.",
    } as const;
    yield { type: EventType.TEXT_MESSAGE_END, messageId } as const;
    yield {
      type: EventType.RUN_FINISHED,
      threadId,
      runId,
      finishReason: "stop",
      usage,
    } as const;
  }

  async function finish(events: AsyncIterable<StreamChunk>) {
    for await (const _event of events);
  }

  test("an edit waits for its owner's approval and is saved once", async () => {
    const chat = await startTurn();
    const model = new ScriptedModel([proposeEdit, reply]);
    await finish(chat.run(model));

    expect(model.calls).toBe(2);
    const turn = await chat.turn();
    expect(turn).toMatchObject({
      status: "succeeded",
      reply: {
        text: "Please review.",
        proposals: [{ path: "main.tex", status: "pending" }],
      },
    });
    expect((await chat.file()).objectKey).toBe("revision-1");
    expect(chat.saved).toEqual([]);

    const { id } = turn.reply!.proposals[0];
    const unavailable = { status: 409 };
    await expect(chat.decide(id, true, "someone-else")).rejects.toMatchObject(
      unavailable,
    );
    await chat.decide(id, true);
    expect(chat.saved).toEqual(["Revised"]);
    expect((await chat.file()).objectKey).not.toBe("revision-1");
    expect((await chat.turn()).reply!.proposals[0].status).toBe("accepted");
    await expect(chat.decide(id, true)).rejects.toMatchObject(unavailable);
    expect(chat.saved).toHaveLength(1);
  });

  test("rejected and outdated edits leave the file alone", async () => {
    for (const outdated of [false, true]) {
      const chat = await startTurn();
      await finish(chat.run(new ScriptedModel([proposeEdit, reply])));
      const { id } = (await chat.turn()).reply!.proposals[0];
      if (outdated) {
        await chat.changeFile();
        await expect(chat.decide(id, true)).rejects.toMatchObject({
          status: 409,
        });
      } else {
        await chat.decide(id, false);
        await expect(chat.decide(id, true)).rejects.toMatchObject({
          status: 409,
        });
      }
      expect(chat.saved).toEqual([]);
      expect((await chat.turn()).reply!.proposals[0].status).toBe(
        outdated ? "pending" : "rejected",
      );
    }
  });

  test("a finished run is charged for every model call", async () => {
    const before = await getAvailablePrepaidBalanceNanos(db, organizationId);
    const chat = await startTurn();
    await finish(chat.run(new ScriptedModel([proposeEdit, reply])));
    expect(await chat.charge()).toMatchObject({
      state: "settled",
      quotedNanos: 2n * callCost,
      units: BigInt(2 * usage.totalTokens),
      holdUntil: null,
    });
    // The plan's allowance covers it.
    expect(2n * callCost).toBeLessThan(BigInt(freeLimits.aiNanos));
    expect(await getAvailablePrepaidBalanceNanos(db, organizationId)).toBe(
      before,
    );
  });

  test("stopping a run aborts the model and releases its hold", async () => {
    const chat = await startTurn();
    let stopped = false;
    const model = new ScriptedModel([
      async function* ({ threadId, runId = "", request }) {
        yield { type: EventType.RUN_STARTED, threadId, runId };
        const signal = request!.signal!;
        await chat.cancel();
        // Without the abort, this would never end.
        await new Promise((resolve) => {
          signal.addEventListener("abort", resolve);
        });
        stopped = true;
      },
    ]);
    await finish(chat.run(model));

    expect(stopped).toBe(true);
    expect(model.calls).toBe(1);
    expect((await chat.turn()).status).toBe("aborted");
    expect(await chat.charge()).toMatchObject({
      state: "failed",
      amountNanos: 0n,
      quotedNanos: 0n,
    });
  });
});
