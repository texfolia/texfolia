import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import * as v from "valibot";

import {
  planSchema,
  unknownEngineTiming,
} from "~/lib/compile/telemetry-schema";

import {
  type BuildInput,
  buildInputSchema,
} from "../../lib/builds/build-input";
import { HttpError } from "../../lib/builds/types";
import {
  type CoordinatorSnapshot,
  ProjectCoordinatorCore,
} from "./coordinator";
import { savedOutputs, type TestEngine } from "./engine.testing";
import {
  type CompileMessage,
  compileQueue,
  deadLetterError,
  processQueueMessage,
} from "./queues";
import { createBuildsRuntime } from "./runtime.testing";
import { memoryStore, type StoredObject } from "./stores.testing";

const project: BuildInput = {
  engine: "pdflatex",
  mainFile: "main.tex",
  version: "source",
  sources: [],
};
const output = {
  pdf: new TextEncoder().encode("%PDF-test"),
  log: "compiled",
  timing: unknownEngineTiming,
};
const persistedSchema = v.looseObject({
  pending: v.nullable(v.looseObject({ due: v.number() })),
  maintenanceAt: v.nullable(v.number()),
  lastActivity: v.number(),
});

async function waitUntil(check: () => boolean) {
  const deadline = Date.now() + 10_000;
  while (!check()) {
    if (Date.now() >= deadline)
      throw new Error("Timed out waiting for local queue delivery");
    await Bun.sleep(10);
  }
}

function harness(engine: TestEngine) {
  const objects = new Map<string, StoredObject>();
  const store = memoryStore(objects);
  const projectId = crypto.randomUUID();
  const messages: { queue: string; body: CompileMessage }[] = [];
  const state: {
    saved: string | null;
    sendFails: boolean;
    onSend: (() => void) | undefined;
  } = {
    saved: null,
    sendFails: false,
    onSend: undefined,
  };
  const alarms: number[] = [];
  const published: CoordinatorSnapshot[] = [];
  const options = {
    projectId,
    store,
    engine: savedOutputs(engine, store, projectId),
    saved: null,
    save(value: string) {
      state.saved = value;
    },
    publish(snapshot: CoordinatorSnapshot) {
      published.push(snapshot);
    },
    async schedule(at: number) {
      alarms.push(at);
    },
    // These tests start builds from the alarm, as a debounced build does.
    debounceMs: 300,
    async overflow(
      body: CompileMessage,
      plan: v.InferOutput<typeof planSchema>,
    ) {
      if (state.sendFails) throw new Error("Queue unavailable");
      messages.push({ queue: compileQueue(plan), body });
      state.onSend?.();
    },
  };
  let core = new ProjectCoordinatorCore(options);
  return {
    get core() {
      return core;
    },
    store,
    objects,
    messages,
    state,
    alarms,
    published,
    projectId: options.projectId,
    async restart(
      change?: (saved: v.InferOutput<typeof persistedSchema>) => void,
    ) {
      await core.close();
      const saved = v.parse(persistedSchema, JSON.parse(state.saved ?? "null"));
      change?.(saved);
      state.saved = JSON.stringify(saved);
      core = new ProjectCoordinatorCore({
        ...options,
        saved: state.saved,
      });
    },
    async submit(plan = "free", body: object = project) {
      await core.submit(
        crypto.randomUUID(),
        v.parse(buildInputSchema, body),
        "digest",
        v.parse(v.fallback(planSchema, "unknown"), plan),
      );
      await this.restart((saved) => {
        if (saved.pending) saved.pending.due = 0;
      });
    },
    deliver(queue: string, body: unknown, attempts = 1) {
      return processQueueMessage({
        queue,
        body,
        attempts,
        coordinator: () => core,
        deliverEmail: () => Promise.reject(new Error("Unexpected email")),
      });
    },
  };
}

test.each([
  { env: undefined, suffix: "-local" },
  { env: "production", suffix: "" },
])(
  "app $env configuration isolates resources and preserves queue policy",
  ({ env, suffix }) => {
    const raw = Bun.JSONC.parse(
      readFileSync(new URL("../../../wrangler.jsonc", import.meta.url), "utf8"),
    ) as Record<string, unknown> & {
      env?: Record<string, Record<string, unknown>>;
    };
    const merged = env ? { ...raw, ...raw.env?.[env] } : raw;
    const config = v.parse(
      v.object({
        name: v.string(),
        r2_buckets: v.array(
          v.object({
            binding: v.string(),
            bucket_name: v.string(),
            remote: v.optional(v.boolean()),
          }),
        ),
        durable_objects: v.object({
          bindings: v.array(v.object({ name: v.string() })),
        }),
        migrations: v.array(v.object({ tag: v.string() })),
        triggers: v.object({ crons: v.array(v.string()) }),
        ratelimits: v.array(
          v.object({
            name: v.string(),
            namespace_id: v.string(),
            simple: v.object({ limit: v.number(), period: v.number() }),
          }),
        ),
        queues: v.object({
          producers: v.array(
            v.object({
              binding: v.string(),
              queue: v.string(),
              remote: v.optional(v.boolean()),
            }),
          ),
          consumers: v.array(
            v.object({
              queue: v.string(),
              max_retries: v.optional(v.number()),
              dead_letter_queue: v.optional(v.string()),
              max_concurrency: v.number(),
              max_batch_size: v.number(),
            }),
          ),
        }),
      }),
      merged,
    );

    expect(config.name).toBe(`texfolia-web${suffix}`);
    expect(config.r2_buckets).toMatchObject([
      { binding: "SOURCES", bucket_name: `texfolia-sources${suffix}` },
      {
        binding: "BUILD_ARTIFACTS",
        bucket_name: `texfolia-compilations${suffix}`,
      },
    ]);

    if (!env) {
      for (const bucket of config.r2_buckets) expect(bucket.remote).toBe(false);
      for (const producer of config.queues.producers)
        expect(producer.remote).toBe(false);
    }

    expect(
      config.durable_objects.bindings.map((binding) => binding.name),
    ).toEqual(["COLLABORATION", "BUILDS", "COMPILE_USAGE", "AGENTS"]);
    expect(config.migrations.map((migration) => migration.tag)).toEqual([
      "v1-collaboration",
      "v2-builds",
      "v3-account-settings",
      "v4-agents",
      "v5-drop-account-settings",
    ]);
    expect(config.triggers.crons).toEqual(["17 * * * *"]);
    expect(config.ratelimits).toContainEqual({
      name: "COMPILE_LIMIT",
      namespace_id: env ? "243" : "244",
      simple: { limit: 2, period: 10 },
    });

    for (const name of ["compile-pro", "compile-free"]) {
      expect(
        config.queues.consumers.find(
          (consumer) => consumer.queue === `${name}${suffix}`,
        ),
      ).toMatchObject({
        max_retries: 1,
        dead_letter_queue: `compile-dlq${suffix}`,
        max_batch_size: 1,
      });
      expect(
        config.queues.producers.some(
          (producer) => producer.queue === `${name}${suffix}`,
        ),
      ).toBe(true);
    }

    expect(
      config.queues.consumers.find(
        (consumer) => consumer.queue === `compile-pro${suffix}`,
      )?.max_concurrency,
    ).toBeGreaterThan(
      config.queues.consumers.find(
        (consumer) => consumer.queue === `compile-free${suffix}`,
      )?.max_concurrency ?? Infinity,
    );
    expect(
      config.queues.consumers.find(
        (consumer) => consumer.queue === `background${suffix}`,
      )?.max_batch_size,
    ).toBeGreaterThan(1);
    expect(
      config.queues.consumers.some(
        (consumer) => consumer.queue === `compile-dlq${suffix}`,
      ),
    ).toBe(true);
    expect(
      config.queues.producers.some(
        (producer) => producer.queue === `background${suffix}`,
      ),
    ).toBe(true);
    expect(config.queues.consumers).toHaveLength(4);
    expect(config.queues.producers).toHaveLength(3);
  },
);

test.each(["", "-local"])(
  "queue delivery routes compile, DLQ, and background messages with suffix '%s'",
  async (suffix) => {
    const calls: unknown[][] = [];
    const deliver = (queue: string, body: unknown) =>
      processQueueMessage({
        queue: `${queue}${suffix}`,
        body,
        attempts: 1,
        async deliverEmail(message) {
          if (message.to === "down@example.com")
            throw new Error("email unavailable");
          calls.push(["email", message.to]);
        },
        async reconcileAiUsage(runId) {
          calls.push(["reconcile-ai-usage", runId]);
        },
        coordinator: (projectId) => ({
          async consume(revision) {
            calls.push(["consume", projectId, revision]);
            return true;
          },
          async fail(revision) {
            calls.push(["fail", projectId, revision]);
          },
        }),
      });
    const projectId = crypto.randomUUID();
    for (const lane of ["compile-pro", "compile-free"])
      expect(await deliver(lane, { projectId, revision: 2 })).toBe(true);

    expect(await deliver("compile-dlq", { projectId, revision: 3 })).toBe(true);
    // Retired maintenance queue messages are acknowledged without touching a coordinator.
    expect(
      await deliver("background", { kind: "maintenance", projectId, at: 5 }),
    ).toBe(true);
    expect(calls).toEqual([
      ["consume", projectId, 2],
      ["consume", projectId, 2],
      ["fail", projectId, 3],
    ]);

    calls.length = 0;
    const email = (to: string) => ({
      kind: "email",
      message: { to, subject: "s", html: "h", text: "t" },
    });

    expect(await deliver("background", email("writer@example.com"))).toBe(true);
    expect(calls).toEqual([["email", "writer@example.com"]]);
    // A delivery failure rejects so the queue retries the message.
    await expect(
      deliver("background", email("down@example.com")),
    ).rejects.toThrow("email unavailable");

    calls.length = 0;
    const runId = crypto.randomUUID();

    expect(
      await deliver("background", { kind: "reconcile-ai-usage", runId }),
    ).toBe(true);
    expect(await deliver("background", { kind: "reconcile-ai-usage" })).toBe(
      true,
    );
    expect(calls).toEqual([
      ["reconcile-ai-usage", runId],
      ["reconcile-ai-usage", undefined],
    ]);
  },
);

test("interactive success stays direct; plan selects only the overflow lane", async () => {
  for (const plan of ["pro", "team", "free", "unknown", "invalid"]) {
    let runs = 0;
    const fixture = harness(async () => {
      runs++;
      return output;
    });
    try {
      await fixture.submit(plan);
      await fixture.core.wake();

      expect(runs).toBe(1);
      expect(fixture.messages).toEqual([]);
      expect(fixture.core.snapshot().current?.status).toBe("succeeded");
      expect(fixture.core.snapshot().current?.timing).toMatchObject({
        delivery: "direct",
        debounceMs: expect.any(Number),
      });
      expect(fixture.alarms.at(-1)).toBeGreaterThan(Date.now());
    } finally {
      await fixture.core.close();
    }
    const failing = harness(async () => {
      throw new Error("Container unavailable");
    });
    try {
      await failing.submit(plan);
      await failing.core.wake();

      expect(failing.messages).toEqual([
        {
          queue:
            plan === "pro" || plan === "team" ? "compile-pro" : "compile-free",
          body: { projectId: failing.projectId, revision: 1 },
        },
      ]);
    } finally {
      await failing.core.close();
    }
  }
});

test("overflow fails once, retries once, then DLQ persists and publishes a terminal failure across restarts", async () => {
  let runs = 0;
  const fixture = harness(async () => {
    runs++;
    throw new Error("Container unavailable");
  });
  try {
    await fixture.submit("pro");
    await fixture.core.wake();
    await fixture.core.wake();

    expect(runs).toBe(1);
    expect(fixture.messages).toHaveLength(1);

    const body = fixture.messages[0]!.body;

    expect(await fixture.deliver("compile-pro", body, 1)).toBe(false);

    await fixture.restart();
    await fixture.core.wake();

    expect(runs).toBe(2);
    expect(await fixture.deliver("compile-pro", body, 2)).toBe(false);
    expect(runs).toBe(3);
    expect(fixture.core.snapshot().current?.status).toBe("queued");
    expect(await fixture.deliver("compile-pro", body, 3)).toBe(false);
    expect(runs).toBe(3);

    fixture.published.length = 0;

    expect(await fixture.deliver("compile-dlq", body)).toBe(true);
    expect(fixture.published[0]?.current).toMatchObject({
      status: "failed",
      error: deadLetterError,
    });
    expect(fixture.core.snapshot().current).toMatchObject({
      status: "failed",
      error: deadLetterError,
    });

    const id = fixture.core.snapshot().current!.id;
    await fixture.restart();

    expect(await fixture.core.get(id)).toMatchObject({
      status: "failed",
      error: deadLetterError,
    });
    expect(await fixture.deliver("compile-dlq", body, 2)).toBe(true);
    expect(await fixture.deliver("compile-pro", body, 2)).toBe(true);
    expect(runs).toBe(3);
  } finally {
    await fixture.core.close();
  }
});

test("the one queued retry can succeed and duplicate delivery does not run TeX again", async () => {
  let runs = 0;
  const fixture = harness(async () => {
    if (++runs < 3) throw new Error("Temporary outage");
    return output;
  });
  try {
    await fixture.submit();
    await fixture.core.wake();
    const body = fixture.messages[0]!.body;

    expect(await fixture.deliver("compile-free", body, 1)).toBe(false);
    expect(await fixture.deliver("compile-free", body, 2)).toBe(true);
    expect(fixture.core.snapshot().current).toMatchObject({
      status: "succeeded",
      timing: { attempt: 3, delivery: "overflow" },
    });
    expect(await fixture.deliver("compile-free", body, 2)).toBe(true);
    expect(runs).toBe(3);
  } finally {
    await fixture.core.close();
  }
});

test("queue delivery during direct handoff waits for the direct run without wasting a queue attempt", async () => {
  let runs = 0;
  const fixture = harness(async () => {
    if (++runs === 1) throw new Error("Direct container failure");
    return output;
  });
  const consumed = Promise.withResolvers<boolean>();
  try {
    await fixture.submit("pro");
    fixture.state.onSend = () => {
      const message = fixture.messages[0]!;
      void fixture
        .deliver(message.queue, message.body)
        .then(consumed.resolve, consumed.reject);
    };
    await fixture.core.wake();

    expect(await consumed.promise).toBe(true);
    expect(runs).toBe(2);
    expect(fixture.core.snapshot().current?.status).toBe("succeeded");
  } finally {
    await fixture.core.close();
  }
});

test("malformed and retired message envelopes are acknowledged without touching a coordinator", async () => {
  const fixture = harness(async () => output);
  try {
    expect(
      await fixture.deliver("compile-free", { projectId: "invalid" }),
    ).toBe(true);
    expect(await fixture.deliver("compile-dlq", {})).toBe(true);
    expect(await fixture.deliver("background", { kind: "invalid" })).toBe(true);

    // Snapshot jobs used revision 0 and a recovery sweep before NAT-380.
    const projectId = crypto.randomUUID();
    for (const lane of ["compile-pro", "compile-dlq"])
      expect(await fixture.deliver(lane, { projectId, revision: 0 })).toBe(
        true,
      );

    expect(await fixture.deliver("background", { kind: "recover" })).toBe(true);
    expect(fixture.state.saved).toBeNull();
  } finally {
    await fixture.core.close();
  }
});

test("late overflow and DLQ messages cannot fail or compile a newer revision", async () => {
  let runs = 0;
  const fixture = harness(async () => {
    if (++runs === 1) throw new Error("Overflow");
    return output;
  });
  try {
    await fixture.submit();
    await fixture.core.wake();
    const old = fixture.messages[0]!.body;
    await fixture.submit("pro");

    expect(await fixture.deliver("compile-free", old)).toBe(true);
    expect(await fixture.deliver("compile-dlq", old)).toBe(true);
    expect(fixture.core.snapshot().current).toMatchObject({
      revision: 2,
      status: "queued",
    });

    await fixture.core.wake();

    expect(await fixture.deliver("compile-dlq", old)).toBe(true);
    expect(fixture.core.snapshot().current).toMatchObject({
      revision: 2,
      status: "succeeded",
    });
    expect(runs).toBe(2);
  } finally {
    await fixture.core.close();
  }
});

test("a failed queue send is recovered by an alarm without rerunning the direct compile", async () => {
  let runs = 0;
  const fixture = harness(async () => {
    runs++;
    throw new Error("Overflow");
  });
  try {
    await fixture.submit();
    fixture.state.sendFails = true;

    await expect(fixture.core.wake()).rejects.toThrow("Queue unavailable");

    await fixture.restart();
    fixture.state.sendFails = false;
    await fixture.core.wake();
    await fixture.core.wake();

    expect(runs).toBe(1);
    expect(fixture.messages).toHaveLength(1);
  } finally {
    await fixture.core.close();
  }
});

test("TeX errors are terminal without pointless infrastructure retries", async () => {
  const fixture = harness(async () => {
    throw new HttpError(422, "Invalid TeX", "error log");
  });
  try {
    await fixture.submit();
    await fixture.core.wake();

    expect(fixture.messages).toEqual([]);
    expect(fixture.core.snapshot().current).toMatchObject({
      status: "failed",
      error: "Invalid TeX",
      log: "error log",
    });
  } finally {
    await fixture.core.close();
  }
});

test("maintenance is delayed, capped to daily hops, and a paused sweep does not hold interactive submissions", async () => {
  const fixture = harness(async () => output);
  const listing = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  try {
    await fixture.submit();
    await fixture.core.wake();
    await fixture.restart((saved) => {
      saved.maintenanceAt = Date.now() - 1;
    });
    const originalKeys = fixture.store.keys.bind(fixture.store);
    fixture.store.keys = async function* (prefix, before) {
      if (prefix.endsWith("/builds/")) {
        listing.resolve();
        await release.promise;
      }
      yield* originalKeys(prefix, before);
    };
    const work = fixture.core.wake();
    await listing.promise;
    const submit = fixture.core.submit(
      crypto.randomUUID(),
      v.parse(buildInputSchema, { ...project, version: "updated" }),
      "digest-updated",
      "free",
    );
    const accepted = await Promise.race([
      submit,
      Bun.sleep(500).then(() => null),
    ]);

    expect(accepted?.status).toBe("queued");

    release.resolve();
    await work;

    expect(fixture.core.snapshot().current).toMatchObject({
      revision: 2,
      status: "queued",
    });
  } finally {
    release.resolve();
    await fixture.core.close();
  }
});

test("local Pro builds progress while a Free build is blocked", async () => {
  const root = await mkdtemp(join(tmpdir(), "priority-queues-"));
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const runtime = createBuildsRuntime({
    path: join(root, "state.sqlite"),
    projectEngine: () => async (_project, context) => {
      if (context.plan === "free") {
        started.resolve();
        await release.promise;
      }
      return output;
    },
  });
  try {
    const freeProject = crypto.randomUUID();
    await runtime.submit(freeProject, project, { plan: "free" });
    await started.promise;
    const projectId = crypto.randomUUID();
    await runtime.submit(projectId, project, { plan: "pro" });
    const snapshotOf = (id: string) => runtime.coordinator(id).snapshot();
    const deadline = Date.now() + 10_000;
    while (snapshotOf(projectId).current?.status !== "succeeded") {
      if (Date.now() >= deadline)
        throw new Error("Timed out waiting for Pro build");
      await Bun.sleep(10);
    }

    expect(snapshotOf(projectId)).toMatchObject({
      current: { status: "succeeded" },
    });
    expect(snapshotOf(freeProject)).toMatchObject({
      current: { status: "running" },
    });
  } finally {
    release.resolve();
    await runtime.close();
    await rm(root, { recursive: true, force: true });
  }
}, 30_000);

test("SQLite delivery retries once and routes the failed interactive job through DLQ", async () => {
  const root = await mkdtemp(join(tmpdir(), "compile-dlq-"));
  const path = join(root, "state.sqlite");
  let runs = 0;
  const runtime = createBuildsRuntime({
    path,
    projectEngine: () => async () => {
      runs++;
      throw new Error("Container unavailable");
    },
  });
  const projectId = crypto.randomUUID();
  const id = crypto.randomUUID();
  const database = new Database(path);
  try {
    expect(
      (await runtime.submit(projectId, project, { id, plan: "pro" })).ok,
    ).toBe(true);

    const retry = database.query<{ attempts: number }, []>(
      "SELECT attempts FROM deliveries WHERE lane = 'compile-pro'",
    );
    const deliveries = database.query(
      "SELECT id FROM deliveries WHERE lane IN ('compile-pro', 'compile-dlq')",
    );
    await waitUntil(() => retry.get()?.attempts === 1);

    expect(retry.get()?.attempts).toBe(1);
    expect(runs).toBe(2);

    database.exec("UPDATE deliveries SET due = 0 WHERE lane = 'compile-pro'");
    await waitUntil(() => deliveries.all().length === 0);

    expect(runtime.coordinator(projectId).snapshot()).toMatchObject({
      current: { status: "failed", error: deadLetterError },
    });
    expect(runs).toBe(3);
    expect(deliveries.all()).toHaveLength(0);
  } finally {
    database.close();
    await runtime.close();
    await rm(root, { recursive: true, force: true });
  }
}, 30_000);

test("retention uses a single native alarm without sweeping early; empty coordinators stay idle", async () => {
  const fixture = harness(async () => output);
  try {
    await fixture.core.wake();

    expect(fixture.alarms).toEqual([]);

    await fixture.submit();
    await fixture.core.wake();
    const deadline = Date.now() + 30 * 24 * 60 * 60_000;
    await fixture.restart((saved) => {
      saved.maintenanceAt = deadline;
    });
    const count = fixture.objects.size;
    const originalKeys = fixture.store.keys.bind(fixture.store);
    let listed = false;
    fixture.store.keys = async function* (prefix, before) {
      listed = true;
      yield* originalKeys(prefix, before);
    };
    await fixture.core.wake();

    expect(listed).toBe(false);
    expect(fixture.objects.size).toBe(count);
    expect(fixture.alarms.at(-1)).toBe(deadline);
  } finally {
    await fixture.core.close();
  }
});

test("ordinary project builds keep the 30-day retention", async () => {
  const fixture = harness(async () => output);
  try {
    await fixture.submit();
    await fixture.core.wake();
    await fixture.restart((saved) => {
      saved.maintenanceAt = Date.now() - 1;
      saved.lastActivity = Date.now() - 24 * 60 * 60_000 - 1000;
    });
    await fixture.core.wake();

    expect(fixture.core.snapshot().current?.status).toBe("succeeded");

    const { lastActivity } = v.parse(
      persistedSchema,
      JSON.parse(fixture.state.saved ?? "null"),
    );

    expect(fixture.alarms.at(-1)).toBe(lastActivity + 30 * 24 * 60 * 60_000);
  } finally {
    await fixture.core.close();
  }
});

test("maintenance during a build waits for it instead of re-scheduling, and changes schedule no immediate cleanup", async () => {
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const fixture = harness(async () => {
    started.resolve();
    await release.promise;
    return output;
  });
  const state = () =>
    v.parse(persistedSchema, JSON.parse(fixture.state.saved ?? "null"));
  try {
    await fixture.submit();
    await fixture.restart((saved) => {
      saved.maintenanceAt = Date.now() - 1;
    });
    const running = fixture.core.wake();
    await started.promise;
    const alarmsBefore = fixture.alarms.length;
    await fixture.core.maintain();
    await fixture.core.maintain();

    expect(fixture.alarms).toHaveLength(alarmsBefore);
    expect(state().maintenanceAt).toBeNull();

    release.resolve();
    await running;

    expect(fixture.alarms.length).toBeGreaterThan(alarmsBefore);
    expect(state().maintenanceAt).toBeGreaterThan(Date.now());

    await fixture.restart((saved) => {
      saved.maintenanceAt = null;
    });
    const alarmsBeforeChanges = fixture.alarms.length;
    for (let change = 0; change < 5; change++) await fixture.core.changed();

    expect(fixture.alarms).toHaveLength(alarmsBeforeChanges + 1);
    expect(state().maintenanceAt).toBe(fixture.alarms.at(-1) ?? null);
    expect(state().maintenanceAt).toBeGreaterThan(
      Date.now() + 29 * 24 * 60 * 60_000,
    );
  } finally {
    release.resolve();
    await fixture.core.close();
  }
});

test("only editors are remembered, and only the most recent ones", async () => {
  const fixture = harness(async () => output);
  const editors = () =>
    Object.keys(
      v.parse(
        v.object({ editors: v.record(v.string(), v.number()) }),
        JSON.parse(fixture.state.saved ?? "null"),
      ).editors,
    );
  const changed = (editorId: string, sequence: number) =>
    fixture.core.changed({ editorId, sequence });
  try {
    for (let change = 0; change < 3; change++) await fixture.core.changed();

    expect(editors()).toEqual([]);
    expect(fixture.core.snapshot().revision).toBe(3);

    const ids = Array.from({ length: 70 }, () => crypto.randomUUID());
    for (const editorId of ids) await changed(editorId, 1);
    // An editor that is still active is not the one forgotten.
    await changed(ids[6]!, 2);
    await changed(crypto.randomUUID(), 1);

    expect(editors()).toHaveLength(64);
    expect(editors()).toContain(ids[6]!);
    expect(editors()).not.toContain(ids[7]!);

    const { revision } = fixture.core.snapshot();
    await changed(ids[6]!, 1);

    expect(fixture.core.snapshot().revision).toBe(revision);
  } finally {
    await fixture.core.close();
  }
});
