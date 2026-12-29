import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  mock,
  test,
} from "bun:test";

import { memoryStream } from "@tanstack/ai";
import { and, eq } from "drizzle-orm";

import { riskBasedPermissions } from "#lib/projects/agent-settings.ts";

import { createDb, type Db } from "../db/index";
import {
  aiRun,
  creditEntry,
  member,
  organization,
  project,
  subscription,
  user,
} from "../db/schema";
import { DATABASE_URL, runDbTests } from "../db/testing";
import type { AgentModel } from "./catalog";
import { say, ScriptedModel } from "./testing";

const model: AgentModel = {
  id: "@cf/test/scripted",
  label: "Scripted",
  pinned: false,
  contextLength: 100_000,
  outputLimit: 1000,
  rates: { inputNanosPerMillion: 1e9, outputNanosPerMillion: 1e9 },
};
let adapter: ScriptedModel;

void mock.module("cloudflare:workers", () => ({
  DurableObject: class {
    constructor(
      readonly ctx: unknown,
      readonly env: unknown,
    ) {}
  },
  WorkerEntrypoint: class {},
  env: {
    DATABASE_URL,
    S3_ENDPOINT: "http://localhost:9000",
    S3_REGION: "auto",
    S3_ACCESS_KEY_ID: "unused",
    S3_SECRET_ACCESS_KEY: "unused",
    SOURCES_BUCKET: "unused",
    ARTIFACTS_BUCKET: "unused",
    BETTER_AUTH_SECRET: "a secret that signs nothing in this test",
    ORIGIN: "http://localhost:3000",
    AI: {},
  },
}));
// The model, its catalog and the log are services outside this process.
void mock.module("@tanstack/ai-cloudflare", () => ({
  createCloudflareText: () => adapter,
}));
void mock.module("./catalog", () => ({ agentCatalog: async () => [model] }));
void mock.module("./durability", () => ({
  runLog: (source: Request | { runId: string }) => memoryStream(source),
}));
const { AgentRuns } = await import("./agent-runs");

/** The parts of a Durable Object's state that outlive an instance. */
function objectState() {
  const stored = new Map<string, unknown>();
  let alarm: number | null = null;
  const waiting: Promise<unknown>[] = [];
  const ctx = {
    waitUntil: (work: Promise<unknown>) => waiting.push(work),
    storage: {
      get: async (key: string) => structuredClone(stored.get(key)),
      put: async (key: string, value: unknown) =>
        void stored.set(key, structuredClone(value)),
      setAlarm: async (time: number) => {
        alarm = time;
      },
      deleteAll: async () => {
        stored.clear();
        alarm = null;
      },
    },
  };
  return {
    stored,
    alarm: () => alarm,
    settled: () => Promise.all(waiting),
    instance: () =>
      new AgentRuns(ctx as unknown as DurableObjectState, {} as Cloudflare.Env),
  };
}

describe.skipIf(!runDbTests)("the object that runs agents", () => {
  let db: Db;
  const userId = `agent-runs-${crypto.randomUUID()}`;
  const organizationId = `agent-runs-${crypto.randomUUID()}`;
  let projectId = "";

  beforeAll(async () => {
    db = await createDb(DATABASE_URL);
    const now = new Date();
    await db.insert(user).values({
      id: userId,
      name: "Agent user",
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
    const [created] = await db
      .insert(project)
      .values({ organizationId, name: "Agent test", memberRole: "editor" })
      .returning();
    projectId = created!.id;
  });

  const join = () =>
    db.insert(member).values({
      id: crypto.randomUUID(),
      organizationId,
      userId,
      role: "member",
      createdAt: new Date(),
    });
  const leave = () =>
    db
      .delete(member)
      .where(
        and(
          eq(member.userId, userId),
          eq(member.organizationId, organizationId),
        ),
      );
  afterEach(leave);

  afterAll(async () => {
    await db
      .delete(subscription)
      .where(eq(subscription.referenceId, organizationId));
    await db.delete(organization).where(eq(organization.id, organizationId));
    await db.delete(user).where(eq(user.id, userId));
    await db.$client.end();
  });

  const send = (threadId: string, runId = `run-${crypto.randomUUID()}`) => ({
    runId,
    request: new Request("https://texfolia.example/api/ai", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Run-Id": runId,
      },
      body: JSON.stringify({
        threadId,
        runId,
        state: {},
        messages: [{ id: "m", role: "user", content: "Hello" }],
        tools: [],
        context: [],
        forwardedProps: { permissions: riskBasedPermissions },
      }),
    }),
  });
  const find = async (runId: string) =>
    (await db.select().from(aiRun).where(eq(aiRun.id, runId)))[0];
  const charge = async (runId: string) =>
    (
      await db
        .select()
        .from(creditEntry)
        .where(eq(creditEntry.id, `ai:${runId}`))
    )[0];

  /** A model that says one word and then waits until it is stopped. */
  const waiting = () =>
    new ScriptedModel([
      say(["Hello", " never"], async (piece, signal) => {
        if (piece === 1)
          await new Promise((resolve) =>
            signal.addEventListener("abort", resolve),
          );
      }),
    ]);

  test("finishes a run after its reader left, and then forgets it", async () => {
    await join();
    const state = objectState();
    adapter = new ScriptedModel([say(["Hi."])]);
    const { runId, request } = send(crypto.randomUUID());
    const response = await state
      .instance()
      .start(request, { projectId, userId });
    expect(response.status).toBe(200);
    expect(state.alarm()).not.toBeNull();
    await response.body!.cancel();
    await state.settled();
    expect((await find(runId))?.status).toBe("completed");
    expect((await charge(runId))?.state).toBe("settled");
    expect(state.stored.size).toBe(0);
    expect(state.alarm()).toBeNull();
  });

  test("allows one run at a time, and stops it when asked", async () => {
    await join();
    const state = objectState();
    const threadId = crypto.randomUUID();
    const runs = state.instance();
    adapter = waiting();
    const first = send(threadId);
    const response = await runs.start(first.request, { projectId, userId });
    while (!adapter.calls) await Bun.sleep(5);
    const second = await runs.start(send(threadId).request, {
      projectId,
      userId,
    });
    expect(second.status).toBe(409);

    await runs.cancel("another-run");
    expect((await find(first.runId))?.status).toBe("running");
    await runs.cancel(first.runId);
    await response.text().catch(() => {});
    await state.settled();
    expect(adapter.calls).toBe(1);
    expect((await find(first.runId))?.status).toBe("aborted");
    expect((await charge(first.runId))?.holdUntil).toBeNull();

    adapter = new ScriptedModel([say(["Again."])]);
    const next = await runs.start(send(threadId).request, {
      projectId,
      userId,
    });
    expect(next.status).toBe(200);
    expect(await next.text()).toContain("Again.");
    await state.settled();
  });

  test("stops a run when its owner loses access to the project", async () => {
    await join();
    const state = objectState();
    const runs = state.instance();
    adapter = waiting();
    const { runId, request } = send(crypto.randomUUID());
    const response = await runs.start(request, { projectId, userId });
    await runs.accessChanged();
    expect((await find(runId))?.status).toBe("running");
    await leave();
    await runs.accessChanged();
    await response.text().catch(() => {});
    await state.settled();
    expect((await find(runId))?.status).toBe("aborted");
  });

  test("refuses a person without access", async () => {
    const state = objectState();
    adapter = new ScriptedModel([]);
    const response = await state
      .instance()
      .start(send(crypto.randomUUID()).request, { projectId, userId });
    expect(response.status).toBe(404);
    expect(state.stored.size).toBe(0);
  });

  test("ends a lost run from its alarm without calling the model again", async () => {
    await join();
    const state = objectState();
    adapter = waiting();
    const { runId, request } = send(crypto.randomUUID());
    const lost = state.instance();
    const response = await lost.start(request, { projectId, userId });
    void response.text().catch(() => {});
    while (!adapter.calls) await Bun.sleep(5);

    const stored = structuredClone(state.stored);
    expect(stored.size).toBe(1);
    await state.instance().alarm();
    expect(adapter.calls).toBe(1);
    expect(await find(runId)).toMatchObject({
      status: "failed",
      errorCode: "interrupted",
    });
    expect((await charge(runId))?.holdUntil).toBeNull();
    expect(state.stored.size).toBe(0);
    expect(state.alarm()).toBeNull();
    await lost.cancel(runId);
    await state.settled();
  });
});
