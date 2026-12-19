import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { PushedPdf } from "~/lib/compile/pdf-frame";
import { unknownEngineTiming } from "~/lib/compile/telemetry-schema";

import { LivePdf } from "../../lib/builds/live-pdf";
import {
  compactWireSnapshot,
  type CoordinatorBuild,
  ProjectCoordinatorCore,
  type RecentJobStore,
} from "./coordinator";
import type { TestEngine } from "./engine.testing";
import { createBuildsRuntime } from "./runtime.testing";
import { buildText, memoryStore } from "./stores.testing";

const output = (source: string) => ({
  pdf: new TextEncoder().encode(`%PDF-${source}`),
  log: source,
  timing: unknownEngineTiming,
});
const source = (text: string) => ({ mainFile: "main.tex", version: text });
async function eventually<T>(read: () => T, check: (value: T) => boolean) {
  const deadline = Date.now() + 4000;
  while (true) {
    const value = await read();
    if (check(value)) return value;
    if (Date.now() > deadline)
      throw new Error(`Timed out: ${JSON.stringify(value)}`);
    await Bun.sleep(10);
  }
}

function submit(
  runtime: ReturnType<typeof createBuildsRuntime>,
  projectId: string,
  id: string,
  text: string,
) {
  return runtime.submit(projectId, source(text), {
    id,
    userId: "coordinator-user",
    plan: "pro",
  });
}

test("rapid revisions debounce; cancelled engines settle before replacement; late PDF cannot win", async () => {
  const root = await mkdtemp(join(tmpdir(), "coordinator-"));
  const firstStarted = Promise.withResolvers<void>();
  const cancellation = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const runs: string[] = [];
  let active = 0;
  let maxActive = 0;
  const engine: TestEngine = async (project, context) => {
    const text = buildText(project);
    runs.push(text);
    maxActive = Math.max(maxActive, ++active);
    if (text === "first") {
      firstStarted.resolve();
      context.signal?.addEventListener("abort", () => cancellation.resolve());
      // Simulate a late response from an engine that takes time to stop.
      await release.promise;
    }
    active--;
    return output(text);
  };
  const runtime = createBuildsRuntime({
    path: join(root, "state.sqlite"),
    projectEngine: () => engine,
    debounceMs: 60,
  });
  const projectId = crypto.randomUUID();
  const ids = Array.from({ length: 4 }, () => crypto.randomUUID());
  try {
    expect(await submit(runtime, projectId, ids[0]!, "first")).toMatchObject({
      ok: true,
    });

    await firstStarted.promise;

    expect(await submit(runtime, projectId, ids[1]!, "discard")).toMatchObject({
      ok: true,
    });

    await cancellation.promise;

    expect(
      await submit(runtime, projectId, ids[2]!, "discard too"),
    ).toMatchObject({ ok: true });
    expect(await submit(runtime, projectId, ids[3]!, "newest")).toMatchObject({
      ok: true,
    });

    await Bun.sleep(90);

    expect(runs).toEqual(["first"]);

    release.resolve();
    const state = await eventually(
      () => runtime.coordinator(projectId).snapshot(),
      (value) => value.current?.status === "succeeded",
    );

    expect(state).toMatchObject({
      revision: 4,
      latestBuild: { id: ids[3], revision: 4, status: "succeeded" },
    });
    expect(runs).toEqual(["first", "newest"]);
    expect(maxActive).toBe(1);

    const core = runtime.coordinator(projectId);
    const supersededJob = await core.get(ids[0]!);

    expect(supersededJob).toMatchObject({
      status: "failed",
      error: "Compilation superseded by a newer revision",
    });
    expect(await core.artifact(ids[0]!)).toBeNull();
    expect(await new Response(await core.artifact(ids[3]!)).text()).toBe(
      "%PDF-newest",
    );
    expect(await submit(runtime, projectId, ids[3]!, "changed")).toMatchObject({
      ok: false,
      status: 409,
    });
    expect(await submit(runtime, projectId, ids[3]!, "newest")).toMatchObject({
      ok: true,
    });
  } finally {
    release.resolve();
    await runtime.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("project engines run independently and durable snapshots resume after a restart", async () => {
  const root = await mkdtemp(join(tmpdir(), "coordinator-"));
  const path = join(root, "state.sqlite");
  const a = crypto.randomUUID(),
    b = crypto.randomUUID();
  const jobA = crypto.randomUUID(),
    jobB = crypto.randomUUID();
  const owners: string[] = [];
  const started = new Set<string>();
  const together = Promise.withResolvers<void>();
  const projectEngine =
    (owner: string): TestEngine =>
    async (project) => {
      owners.push(owner);
      started.add(owner);
      if (started.size === 2) together.resolve();
      await together.promise;
      return output(buildText(project));
    };
  // Long enough that a slow runner still shuts down before the debounce
  // fires; the restart picks up the saved alarm about a second later.
  const first = createBuildsRuntime({ path, projectEngine, debounceMs: 1000 });
  await submit(first, a, jobA, "a");
  await submit(first, b, jobB, "b");
  // Shutdown before the debounce fires. Reopening must recover both pending snapshots.
  await first.close();
  const restarted = createBuildsRuntime({
    path,
    projectEngine,
    debounceMs: 50,
  });
  try {
    await eventually(
      () => restarted.coordinator(a).snapshot(),
      (value) => value.current?.status === "succeeded",
    );
    await eventually(
      () => restarted.coordinator(b).snapshot(),
      (value) => value.current?.status === "succeeded",
    );

    expect(owners.sort()).toEqual([a, b].sort());

    const core = restarted.coordinator(a);

    expect(await core.artifact(jobB)).toBeNull();
    expect(await new Response(await core.artifact(jobA)).text()).toBe("%PDF-a");
  } finally {
    together.resolve();
    await restarted.close();
  }
  const reopened = createBuildsRuntime({ path, projectEngine });

  expect(reopened.coordinator(a).snapshot().latestBuild?.id).toBe(jobA);

  await reopened.close();
  await rm(root, { recursive: true, force: true });
});

test("out-of-order editor requests cannot replace a newer source revision", async () => {
  const root = await mkdtemp(join(tmpdir(), "coordinator-order-"));
  const path = join(root, "state.sqlite");
  const projectId = crypto.randomUUID(),
    editorId = crypto.randomUUID();
  const engine: TestEngine = async (project) => output(buildText(project));
  const submitVersion = (
    runtime: ReturnType<typeof createBuildsRuntime>,
    sequence: number,
  ) =>
    runtime.submit(projectId, source(String(sequence)), {
      editor: { editorId, sequence },
    });
  const first = createBuildsRuntime({
    path,
    projectEngine: () => engine,
  });

  expect(await submitVersion(first, 2)).toMatchObject({ ok: true });
  expect(await submitVersion(first, 1)).toMatchObject({
    ok: false,
    status: 409,
  });

  await first.close();
  const restarted = createBuildsRuntime({
    path,
    projectEngine: () => engine,
  });
  try {
    expect(await submitVersion(restarted, 1)).toMatchObject({
      ok: false,
      status: 409,
    });

    const state = restarted.coordinator(projectId).snapshot();

    expect(state.revision).toBe(1);
  } finally {
    await restarted.close();
    await rm(root, { recursive: true, force: true });
  }
});

const diagnostic = {
  severity: "error",
  kind: "error",
  source: "tex",
  message: "Undefined control sequence.",
  path: "main.tex",
  line: 5,
  context: "\\foo",
} as const;

test("a build keeps its diagnostics, and a cut of its log, for the snapshot", async () => {
  const root = await mkdtemp(join(tmpdir(), "coordinator-"));
  // Longer than the app keeps in snapshots, as the compiler's logs may be.
  const log = `${"x".repeat(300 * 1024)}\n…\n${"y".repeat(200 * 1024)}`;
  const reconciled: { id: string; log?: string; diagnostics?: unknown }[] = [];
  const engine: TestEngine = async (project) => ({
    ...output(buildText(project)),
    log,
    diagnostics: [diagnostic],
  });
  const runtime = createBuildsRuntime({
    path: join(root, "state.sqlite"),
    projectEngine: () => engine,
    reconcileJob: async (job) => {
      reconciled.push(job);
    },
  });
  const projectId = crypto.randomUUID();
  const ids = [crypto.randomUUID(), crypto.randomUUID()];
  try {
    await submit(runtime, projectId, ids[0]!, "first");
    const first = await eventually(
      () => runtime.coordinator(projectId).snapshot(),
      (value) => value.current?.status === "succeeded",
    );

    expect(first.current?.diagnostics).toEqual([diagnostic]);
    expect(first.latestBuild?.diagnostics).toEqual([diagnostic]);
    // The job record gets the whole log; the snapshot a cut of it.
    expect(reconciled).toMatchObject([
      { id: ids[0], log, diagnostics: [diagnostic] },
    ]);

    const kept = first.current?.log ?? "";

    expect(kept.length).toBeLessThan(65 * 1024);
    expect(kept.startsWith("xxx")).toBe(true);
    expect(kept.endsWith("yyy")).toBe(true);
    expect(kept).toContain("\n…\n");

    await submit(runtime, projectId, ids[1]!, "second");
    await eventually(
      () => runtime.coordinator(projectId).snapshot(),
      (value) =>
        value.current?.id === ids[1] && value.current?.status === "succeeded",
    );
    // An older build's diagnostics are in its job record only.
    const older = await runtime.coordinator(projectId).get(ids[0]!);

    expect(older).toMatchObject({ id: ids[0], status: "succeeded" });
    expect(older?.diagnostics).toBeUndefined();
  } finally {
    await runtime.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("fast preview publishes immediately and runs background full convergence when references changed", async () => {
  const root = await mkdtemp(join(tmpdir(), "coordinator-"));
  const calls: { fast?: boolean; clean?: boolean; version: string }[] = [];
  const projectId = crypto.randomUUID();
  const fastId = crypto.randomUUID();
  const snapshots: ReturnType<
    ReturnType<typeof createBuildsRuntime>["coordinator"]
  >["snapshot"] extends () => infer S
    ? S[]
    : never = [];
  const engine: TestEngine = async (project, context) => {
    calls.push({
      fast: context.fast,
      clean: context.clean,
      version: project.version,
    });
    if (context.fast) {
      return {
        ...output(`${project.version}-fast`),
        passMode: "fast",
        needsConvergence: true,
        timing: {
          ...unknownEngineTiming,
          passMode: "fast",
          needsConvergence: true,
        },
      };
    }
    snapshots.push(runtime.coordinator(projectId).snapshot());
    return {
      ...output(`${project.version}-full`),
      passMode: "full",
      needsConvergence: false,
      timing: {
        ...unknownEngineTiming,
        passMode: "full",
      },
    };
  };
  const runtime = createBuildsRuntime({
    path: join(root, "state.sqlite"),
    projectEngine: () => engine,
    debounceMs: 60,
  });
  try {
    await runtime.submit(projectId, source("with-citation"), {
      id: fastId,
      userId: "coordinator-user",
      plan: "pro",
      fast: true,
      immediate: true,
    });

    // Wait for background full convergence to finish.
    const converged = await eventually(
      () => runtime.coordinator(projectId).snapshot(),
      (value) =>
        value.current?.convergenceOf === fastId &&
        value.current.status === "succeeded",
    );

    expect(calls).toEqual([
      { fast: true, clean: false, version: "with-citation" },
      { fast: false, clean: false, version: "with-citation" },
    ]);

    // The fast preview was published immediately before convergence finished.
    const snapshotDuringConvergence = snapshots[0];

    expect(snapshotDuringConvergence?.artifacts?.id).toBe(fastId);
    expect(snapshotDuringConvergence?.artifacts?.passMode).toBe("fast");
    expect(snapshotDuringConvergence?.artifacts?.converged).toBe(false);
    expect(snapshotDuringConvergence?.current?.convergenceOf).toBe(fastId);
    expect(snapshotDuringConvergence?.current?.status).toBe("running");
    // The converged build replaced the artifacts with converged: true.
    expect(converged.artifacts?.id).toBe(converged.current?.id);
    expect(converged.artifacts?.passMode).toBe("full");
    expect(converged.artifacts?.converged).toBe(true);
  } finally {
    await runtime.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("fast preview skips background convergence on prose-only edits and clean build always runs full", async () => {
  const root = await mkdtemp(join(tmpdir(), "coordinator-"));
  const calls: { fast?: boolean; clean?: boolean; version: string }[] = [];
  const engine: TestEngine = async (project, context) => {
    calls.push({
      fast: context.fast,
      clean: context.clean,
      version: project.version,
    });
    return {
      ...output(project.version),
      passMode: context.fast ? "fast" : "full",
      needsConvergence: false,
      timing: {
        ...unknownEngineTiming,
        passMode: context.fast ? "fast" : "full",
      },
    };
  };
  const runtime = createBuildsRuntime({
    path: join(root, "state.sqlite"),
    projectEngine: () => engine,
    debounceMs: 60,
  });
  const projectId = crypto.randomUUID();
  const proseId = crypto.randomUUID();
  const cleanId = crypto.randomUUID();
  try {
    await runtime.submit(projectId, source("prose-edit"), {
      id: proseId,
      userId: "coordinator-user",
      plan: "pro",
      fast: true,
      immediate: true,
    });
    const afterProse = await eventually(
      () => runtime.coordinator(projectId).snapshot(),
      (value) =>
        value.current?.id === proseId && value.current.status === "succeeded",
    );
    await Bun.sleep(50);

    expect(calls).toEqual([
      { fast: true, clean: false, version: "prose-edit" },
    ]);
    expect(afterProse.artifacts?.passMode).toBe("fast");
    expect(afterProse.artifacts?.converged).toBe(true);

    // Clean build always forces clean: true, fast: false even if fast: true is passed.
    await runtime.submit(projectId, source("prose-edit"), {
      id: cleanId,
      userId: "coordinator-user",
      plan: "pro",
      clean: true,
      fast: true,
      immediate: true,
    });
    const afterClean = await eventually(
      () => runtime.coordinator(projectId).snapshot(),
      (value) =>
        value.current?.id === cleanId && value.current.status === "succeeded",
    );

    expect(calls).toEqual([
      { fast: true, clean: false, version: "prose-edit" },
      { fast: false, clean: true, version: "prose-edit" },
    ]);
    expect(afterClean.artifacts?.passMode).toBe("full");
    expect(afterClean.artifacts?.converged).toBe(true);
  } finally {
    await runtime.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("normalized recentJobs stay out of saved state blobs and wire broadcasts stay compact", async () => {
  const projectId = crypto.randomUUID();
  const savedBlobs: string[] = [];
  const published: {
    frame: ReturnType<typeof compactWireSnapshot>;
    currentTerminal: boolean;
  }[] = [];
  const recentMap = new Map<string, CoordinatorBuild>();
  const recentJobs: RecentJobStore = {
    get: (id) => recentMap.get(id) ?? null,
    put: (job) => {
      recentMap.set(job.id, job);
    },
    clear: () => {
      recentMap.clear();
    },
  };
  const bigLog = "L".repeat(32 * 1024);
  const store = memoryStore();
  const core = new ProjectCoordinatorCore({
    projectId,
    saved: null,
    save: (value) => savedBlobs.push(value),
    recentJobs,
    publish: (snapshot, detail) =>
      published.push({
        frame: compactWireSnapshot(snapshot, {
          includeCurrentOutput: detail.currentTerminal,
        }),
        currentTerminal: detail.currentTerminal,
      }),
    schedule: async () => {},
    overflow: async () => {},
    store,
    engine: async (_project, context) => {
      const key = `projects/${projectId}/builds/${context.jobId}/main.pdf`;
      const pdf = new TextEncoder().encode("%PDF-test");
      await store.create(key, pdf);
      return {
        files: [{ path: "main.pdf", key, sizeBytes: pdf.byteLength }],
        sizeBytes: pdf.byteLength,
        log: bigLog,
        diagnostics: [
          {
            severity: "warning",
            kind: "bad-box",
            source: "tex",
            message: "Overfull hbox",
            path: "main.tex",
            line: 1,
          },
        ],
        omittedDiagnostics: {},
        timing: unknownEngineTiming,
      };
    },
  });

  try {
    const firstId = crypto.randomUUID();
    const secondId = crypto.randomUUID();
    await core.submit(
      firstId,
      { engine: "pdflatex", mainFile: "main.tex", version: "v1", sources: [] },
      "sub-1",
      "pro",
      undefined,
      { clean: false, builtBy: "Alice", immediate: true },
    );
    // The submission starts the build itself.
    await eventually(
      () => core.snapshot(),
      (value) => value.current?.status === "succeeded",
    );

    // Terminal publish includes current's log/diagnostics once, never on latestBuild.
    const terminalEvent = published.find((e) => e.currentTerminal);

    expect(terminalEvent).toBeDefined();
    expect(terminalEvent?.frame.current?.log).toBe(bigLog);
    expect(terminalEvent?.frame.current?.diagnostics?.length).toBe(1);
    expect(terminalEvent?.frame.latestBuild?.log).toBeUndefined();
    expect(terminalEvent?.frame.latestBuild?.diagnostics).toBeUndefined();

    // Non-terminal change broadcasts compact frames without repeating logs/diagnostics.
    await core.changed();
    const afterChanged = published.at(-1);

    expect(afterChanged?.currentTerminal).toBe(false);
    expect(afterChanged?.frame.stale).toBe(true);
    expect(afterChanged?.frame.current?.log).toBeUndefined();
    expect(afterChanged?.frame.latestBuild?.log).toBeUndefined();

    // Submitting a second build moves the first into normalized recentJobs, not state_chunks.
    await core.submit(
      secondId,
      { engine: "pdflatex", mainFile: "main.tex", version: "v2", sources: [] },
      "sub-2",
      "pro",
      undefined,
      { clean: false, builtBy: "Alice", immediate: true },
    );

    expect(recentMap.has(firstId)).toBe(true);
    expect((await core.get(firstId))?.id).toBe(firstId);

    const lastBlob = JSON.parse(savedBlobs.at(-1) ?? "{}") as {
      recentJobs?: unknown[];
    };

    expect(lastBlob.recentJobs).toEqual([]);
  } finally {
    await core.close();
  }
});

test("due builds start on the submitting request, and the alarm is only a watchdog", async () => {
  const projectId = crypto.randomUUID();
  const store = memoryStore();
  const alarms: number[] = [];
  const runs: { version: string; fast: boolean }[] = [];
  const core = new ProjectCoordinatorCore({
    projectId,
    saved: null,
    save: () => {},
    schedule: async (at) => {
      alarms.push(at);
    },
    overflow: async () => {},
    store,
    engine: async (project, context) => {
      runs.push({ version: project.version, fast: Boolean(context.fast) });
      const key = `projects/${projectId}/builds/${context.jobId}/main.pdf`;
      const pdf = new TextEncoder().encode("%PDF-test");
      await store.create(key, pdf);
      return {
        files: [{ path: "main.pdf", key, sizeBytes: pdf.byteLength }],
        sizeBytes: pdf.byteLength,
        log: "",
        diagnostics: [],
        omittedDiagnostics: {},
        timing: unknownEngineTiming,
        // The first, fast pass asks for a full pass after it.
        needsConvergence: Boolean(context.fast),
      };
    },
  });
  try {
    const submittedAt = Date.now();
    // An auto-compile has no server-side debounce either.
    await core.submit(
      crypto.randomUUID(),
      { engine: "pdflatex", mainFile: "main.tex", version: "v1", sources: [] },
      "sub-1",
      "pro",
      undefined,
      { clean: false, fast: true, builtBy: "Alice" },
    );

    // Nothing calls wake(): the submission and the fast pass start both builds.
    const done = await eventually(
      () => core.snapshot(),
      (value) =>
        value.current?.status === "succeeded" &&
        value.current.convergenceOf !== undefined,
    );

    expect(done.artifacts?.converged).toBe(true);
    expect(runs).toEqual([
      { version: "v1", fast: true },
      { version: "v1", fast: false },
    ]);
    // The first alarm only recovers a start that never happened.
    expect(alarms[0]).toBeGreaterThanOrEqual(submittedAt + 5_000);
  } finally {
    await core.close();
  }
});

test("admission's reservation runs the first attempt, and a build that never runs releases it", async () => {
  const projectId = crypto.randomUUID();
  const store = memoryStore();
  const released: string[] = [];
  const reservations: (string | undefined)[] = [];
  const core = new ProjectCoordinatorCore({
    projectId,
    saved: null,
    save: () => {},
    schedule: async () => {},
    overflow: async () => {},
    store,
    // Builds wait, so a newer submission can replace one before it starts.
    debounceMs: 60_000,
    releaseReservation: ({ id }) => released.push(id),
    engine: async (_project, context) => {
      reservations.push(context.reservation?.id);
      const key = `projects/${projectId}/builds/${context.jobId}/main.pdf`;
      const pdf = new TextEncoder().encode("%PDF-test");
      await store.create(key, pdf);
      return {
        files: [{ path: "main.pdf", key, sizeBytes: pdf.byteLength }],
        sizeBytes: pdf.byteLength,
        log: "",
        diagnostics: [],
        omittedDiagnostics: {},
        timing: unknownEngineTiming,
      };
    },
  });
  const reserve = (id: string) => ({ id, timeoutMs: 1_000, userId: "user" });
  const submit = (version: string, reservation: string, immediate = false) =>
    core.submit(
      crypto.randomUUID(),
      { engine: "pdflatex", mainFile: "main.tex", version, sources: [] },
      `sub-${version}`,
      "pro",
      undefined,
      {
        clean: false,
        builtBy: "Alice",
        userId: "user",
        immediate,
        reservation: reserve(reservation),
      },
    );
  try {
    await submit("v1", "first");
    // Replaced before it started: its time goes back.
    await submit("v2", "second", true);

    expect(released).toEqual(["first"]);

    await eventually(
      () => core.snapshot(),
      (value) => value.current?.status === "succeeded",
    );

    expect(reservations).toEqual(["second"]);

    // The same sources reuse the build, so nothing runs.
    await submit("v2", "third", true);

    expect(released).toEqual(["first", "third"]);
    expect(reservations).toEqual(["second"]);
  } finally {
    await core.close();
  }
});

test("a small finished PDF is pushed before the snapshot that names it", async () => {
  const projectId = crypto.randomUUID();
  const store = memoryStore();
  const order: string[] = [];
  const pushed: PushedPdf[] = [];
  const epochs: (number | undefined)[] = [];
  const hash = "c".repeat(64);
  const core = new ProjectCoordinatorCore({
    projectId,
    saved: null,
    save: () => {},
    publish: (_snapshot, detail) => {
      if (detail.currentTerminal) order.push("snapshot");
    },
    pushPdf: (pdf) => {
      order.push("pdf");
      pushed.push(pdf);
    },
    schedule: async () => {},
    overflow: async () => {},
    store,
    engine: async (_project, context) => {
      epochs.push(context.sourceDateEpoch);
      const key = `projects/${projectId}/builds/${context.jobId}/main.pdf`;
      const pdf = new TextEncoder().encode("%PDF-pushed");
      const live = new LivePdf();
      context.onPdf?.(live);
      live.write(pdf);
      live.complete();
      await store.create(key, pdf);
      return {
        files: [{ path: "main.pdf", key, sizeBytes: pdf.byteLength }],
        sizeBytes: pdf.byteLength,
        log: "",
        diagnostics: [],
        omittedDiagnostics: {},
        timing: unknownEngineTiming,
        pdfSha256: hash,
      };
    },
  });
  try {
    const id = crypto.randomUUID();
    await core.submit(
      id,
      { engine: "pdflatex", mainFile: "main.tex", version: "v1", sources: [] },
      "sub-1",
      "pro",
      undefined,
      { clean: false, builtBy: "Alice", immediate: true },
    );
    const done = await eventually(
      () => core.snapshot(),
      (value) => value.current?.status === "succeeded",
    );

    expect(order).toEqual(["pdf", "snapshot"]);
    expect(pushed[0]?.key).toBe(`projects/${projectId}/builds/${id}/main.pdf`);
    expect(pushed[0]?.sha256).toBe(hash);
    expect(new TextDecoder().decode(pushed[0]?.bytes)).toBe("%PDF-pushed");
    expect(done.artifacts?.pdfSha256).toBe(hash);
    // TeX dates the PDF by when the build was asked for.
    expect(epochs).toEqual([
      Math.floor(Date.parse(done.current!.createdAt) / 1000),
    ]);
  } finally {
    await core.close();
  }
});

test("a convergence build dates its PDF like the preview it converges", async () => {
  const root = await mkdtemp(join(tmpdir(), "coordinator-"));
  const projectId = crypto.randomUUID();
  const fastId = crypto.randomUUID();
  const epochs: (number | undefined)[] = [];
  const engine: TestEngine = async (project, context) => {
    epochs.push(context.sourceDateEpoch);
    // The convergence build is asked for in a later second than the preview.
    if (context.fast) await Bun.sleep(1100);
    if (context.fast)
      return {
        ...output(`${project.version}-fast`),
        passMode: "fast",
        needsConvergence: true,
      };
    return { ...output(`${project.version}-full`), passMode: "full" };
  };
  const runtime = createBuildsRuntime({
    path: join(root, "state.sqlite"),
    projectEngine: () => engine,
    debounceMs: 60,
  });
  try {
    await runtime.submit(projectId, source("with-citation"), {
      id: fastId,
      userId: "coordinator-user",
      plan: "pro",
      fast: true,
      immediate: true,
    });
    await eventually(
      () => runtime.coordinator(projectId).snapshot(),
      (value) =>
        value.current?.convergenceOf === fastId &&
        value.current.status === "succeeded",
    );

    expect(epochs).toHaveLength(2);
    expect(epochs[1]).toBe(epochs[0]);
  } finally {
    await runtime.close();
    await rm(root, { recursive: true, force: true });
  }
});
