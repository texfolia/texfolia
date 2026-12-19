import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { unknownEngineTiming } from "~/lib/compile/telemetry-schema";

import { EngineError, HttpError } from "../../lib/builds/types";
import { isCacheCorruptionError, ProjectCoordinatorCore } from "./coordinator";
import { savedOutputs, type TestEngine } from "./engine.testing";
import { createBuildsRuntime } from "./runtime.testing";
import { buildText, memoryStore, type StoredObject } from "./stores.testing";

const timing = {
  ...unknownEngineTiming,
  engine: "pdflatex",
  compileMs: 10,
} as const;
const encode = (text: string) => new TextEncoder().encode(text);
const output = (text: string) => ({
  pdf: new TextEncoder().encode(`%PDF-${text}`),
  log: `log-${text}`,
  timing,
  files: {
    "main.pdf": encode(`%PDF-${text}`),
    "main.log": encode(`log-${text}`),
    "main.aux": encode(`aux-${text}`),
    "nested/custom.bin": new Uint8Array([0, 1, 2, 255]),
  },
});

async function createBuildFixture(debounceMs = 0) {
  const root = await mkdtemp(join(tmpdir(), "builds-"));
  const path = join(root, "store.sqlite");
  const projectId = crypto.randomUUID();
  const calls: { text: string; clean: boolean }[] = [];
  const engine: TestEngine = async (project, context) => {
    const text = buildText(project);
    calls.push({ text, clean: context.clean ?? false });
    if (project.engine !== "pdflatex")
      return { ...output(text), timing: { ...timing, engine: project.engine } };
    if (text === "broken")
      throw new HttpError(
        422,
        "Bad TeX",
        "(./out/main.aux)\n./main.tex:5: Undefined control sequence.\nl.5 \\foo",
        timing,
      );
    if (text === "cache fails" && !context.clean)
      throw new HttpError(
        422,
        "Bad cache",
        "./out/main.aux:12: Undefined control sequence.\nl.12 \\select@language{french}",
        timing,
      );
    return output(text);
  };
  let runtime = createBuildsRuntime({
    path,
    projectEngine: () => engine,
    debounceMs,
  });
  const coordinator = () => runtime.coordinator(projectId);
  const snapshot = () => coordinator().snapshot();
  async function compile(
    text: string,
    clean = false,
    engine?: "pdflatex" | "xelatex" | "lualatex",
  ) {
    const id = crypto.randomUUID();

    expect(
      (
        await runtime.submit(
          projectId,
          {
            engine,
            mainFile: "main.tex",
            version: text,
          },
          { id, builtBy: "Ada", clean },
        )
      ).ok,
    ).toBe(true);

    for (let count = 0; count < 200; count++) {
      const state = snapshot();
      if (
        state.current?.id === id &&
        ["succeeded", "failed"].includes(state.current.status)
      )
        return state;
      await Bun.sleep(10);
    }
    throw new Error("Compile did not finish");
  }
  const file = async (path: string) =>
    new Response(await coordinator().file(path));
  return {
    path,
    projectId,
    calls,
    coordinator,
    snapshot,
    compile,
    file,
    async restart() {
      await runtime.close();
      runtime = createBuildsRuntime({
        path,
        projectEngine: () => engine,
        debounceMs,
      });
    },
    async close() {
      await runtime.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}

test("shared build and archive survive a failed compile and restart", async () => {
  const fixture = await createBuildFixture();
  const { compile, snapshot, file, calls, coordinator } = fixture;
  try {
    let good = await compile("first");

    expect(good.artifacts).toMatchObject({
      builtBy: "Ada",
      engine: "pdflatex",
      revision: 1,
    });
    expect(good.artifacts?.files.map((file) => file.path).sort()).toEqual([
      "main.aux",
      "main.log",
      "main.pdf",
      "nested/custom.bin",
    ]);
    expect(
      new Uint8Array(await (await file("nested/custom.bin")).arrayBuffer()),
    ).toEqual(new Uint8Array([0, 1, 2, 255]));

    const refreshing = compile("first");
    await Bun.sleep(10);

    expect(snapshot().stale).toBe(false);

    good = await refreshing;
    const firstId = good.artifacts!.id;
    const failed = await compile("broken");

    expect(failed.current?.status).toBe("failed");
    expect(failed.latestBuild?.id).toBe(firstId);
    expect(failed.stale).toBe(true);
    expect(await (await file("main.pdf")).text()).toBe("%PDF-first");
    expect(await (await file("main.aux")).text()).toBe("aux-first");
    expect(await (await file("main.log")).text()).toBe(
      "(./out/main.aux)\n./main.tex:5: Undefined control sequence.\nl.5 \\foo",
    );
    // Ordinary LaTeX syntax errors on a cached project compile once (no clean retry).
    expect(
      calls.filter((call) => call.text === "broken").map((call) => call.clean),
    ).toEqual([false]);
    expect(await coordinator().file("../../other-project/main.pdf")).toBeNull();

    await fixture.restart();

    expect(await (await file("main.pdf")).text()).toBe("%PDF-first");

    await compile("recovered");

    expect(calls.at(-1)?.clean).toBe(false);
  } finally {
    await fixture.close();
  }
});

test("cache failures retry cleanly and explicit clean builds bypass a populated cache", async () => {
  const fixture = await createBuildFixture();
  const { compile, calls } = fixture;
  try {
    await compile("first");
    const second = await compile("cache fails");

    expect(second.current?.status).toBe("succeeded");
    expect(second.stale).toBe(false);
    expect(
      calls
        .filter((call) => call.text === "cache fails")
        .map((call) => call.clean),
    ).toEqual([false, true]);

    await compile("clean", true);

    expect(calls.at(-1)).toEqual({ text: "clean", clean: true });
  } finally {
    await fixture.close();
  }
});

test("recompiling unchanged sources short-circuits on matching digest and explicit compiles skip debounce", async () => {
  const fixture = await createBuildFixture(300);
  const { calls, coordinator } = fixture;
  try {
    const firstId = crypto.randomUUID();
    const started = performance.now();
    const firstSubmit = await coordinator().submit(
      firstId,
      {
        engine: "pdflatex",
        mainFile: "main.tex",
        version: "same",
        sources: [],
      },
      "digest-same",
      "pro",
      undefined,
      { clean: false, builtBy: "Ada", immediate: true },
    );

    expect(firstSubmit.status).toBe("queued");

    for (let i = 0; i < 100; i++) {
      if (coordinator().snapshot().current?.status === "succeeded") break;
      await Bun.sleep(5);
    }
    const elapsed = performance.now() - started;

    expect(coordinator().snapshot().current?.status).toBe("succeeded");
    expect(elapsed).toBeLessThan(250);
    expect(calls).toEqual([{ text: "same", clean: false }]);

    // Recompiling unchanged sources without clean short-circuits immediately.
    const secondId = crypto.randomUUID();
    const secondSubmit = await coordinator().submit(
      secondId,
      {
        engine: "pdflatex",
        mainFile: "main.tex",
        version: "same",
        sources: [],
      },
      "digest-same-2",
      "pro",
      undefined,
      { clean: false, builtBy: "Ada", immediate: true },
    );

    expect(secondSubmit.status).toBe("succeeded");
    expect(calls).toEqual([{ text: "same", clean: false }]);
    expect(
      await new Response(await coordinator().artifact(secondId)).text(),
    ).toBe("%PDF-same");
  } finally {
    await fixture.close();
  }
});

test("isCacheCorruptionError distinguishes syntax errors from stale auxiliary file errors", () => {
  expect(
    isCacheCorruptionError(
      new HttpError(
        422,
        "LaTeX compilation failed",
        "(./out/main.aux)\n./main.tex:10: Undefined control sequence.\nl.10 \\bogus",
      ),
    ),
  ).toBe(false);
  expect(
    isCacheCorruptionError(
      new HttpError(
        422,
        "LaTeX compilation failed",
        "./out/main.aux:14: Undefined control sequence.",
      ),
    ),
  ).toBe(true);
  expect(
    isCacheCorruptionError(
      new HttpError(
        422,
        "LaTeX compilation failed",
        "(./out/main.toc\n! Argument of \\contentsline has an extra }.",
      ),
    ),
  ).toBe(true);
  expect(
    isCacheCorruptionError(
      new HttpError(
        422,
        "LaTeX compilation failed",
        "Package biblatex Error: Incompatible 'main.bbl' version.",
      ),
    ),
  ).toBe(true);
  expect(
    isCacheCorruptionError(
      new HttpError(
        422,
        "LaTeX compilation failed",
        "Package babel Error: You haven't loaded the option 'french' yet.",
      ),
    ),
  ).toBe(true);
});

test("succeeded snapshot is published before slow reconcileJob finishes", async () => {
  const root = await mkdtemp(join(tmpdir(), "builds-publish-"));
  const reconcileStarted = Promise.withResolvers<void>();
  const releaseReconcile = Promise.withResolvers<void>();
  let reconcileCompleted = false;
  const runtime = createBuildsRuntime({
    path: join(root, "store.sqlite"),
    projectEngine: () => async (project) => output(buildText(project)),
    reconcileJob: async () => {
      reconcileStarted.resolve();
      await releaseReconcile.promise;
      reconcileCompleted = true;
    },
  });
  const projectId = crypto.randomUUID();
  const id = crypto.randomUUID();
  try {
    await runtime.submit(
      projectId,
      {
        engine: "pdflatex",
        mainFile: "main.tex",
        version: "fast",
        sources: [],
      },
      { id, builtBy: "Ada", immediate: true },
    );
    for (let i = 0; i < 100; i++) {
      if (
        runtime.coordinator(projectId).snapshot().current?.status ===
        "succeeded"
      )
        break;
      await Bun.sleep(5);
    }

    expect(runtime.coordinator(projectId).snapshot().current?.status).toBe(
      "succeeded",
    );

    await reconcileStarted.promise;

    expect(reconcileCompleted).toBe(false);

    releaseReconcile.resolve();
    await runtime.close();

    expect(reconcileCompleted).toBe(true);
  } finally {
    releaseReconcile.resolve();
    await rm(root, { recursive: true, force: true });
  }
});

test("switching engine needs no clean build: the compiler keeps a cache per engine", async () => {
  const fixture = await createBuildFixture();
  const { compile, calls } = fixture;
  try {
    await compile("pdflatex");
    await compile("pdflatex again");

    expect(calls.at(-1)).toEqual({ text: "pdflatex again", clean: false });

    await compile("xelatex", false, "xelatex");

    expect(calls.at(-1)).toEqual({ text: "xelatex", clean: false });

    await compile("xelatex again", false, "xelatex");

    expect(calls.at(-1)).toEqual({ text: "xelatex again", clean: false });

    await compile("back to pdflatex");

    expect(calls.at(-1)).toEqual({ text: "back to pdflatex", clean: false });
  } finally {
    await fixture.close();
  }
});

test("cleanup removes old build generations", async () => {
  const fixture = await createBuildFixture();
  const { compile, path, coordinator, snapshot } = fixture;
  try {
    const first = await compile("first");
    const firstId = first.artifacts!.id;
    await compile("second");

    expect(await coordinator().artifact(firstId)).toBeNull();

    const db = new Database(path, { readonly: true });
    const cleanupDeadline = Date.now() + 3000;
    while (
      Date.now() < cleanupDeadline &&
      db
        .query<{ count: number }, []>(
          "SELECT COUNT(*) AS count FROM objects WHERE key LIKE '%/builds/%'",
        )
        .get()!.count !== 4
    )
      await Bun.sleep(25);
    const artifacts = db
      .query<{ key: string }, []>(
        "SELECT key FROM objects WHERE key LIKE '%/builds/%'",
      )
      .all();

    expect(artifacts).toHaveLength(4);

    db.close();
    await fixture.restart();
    await coordinator().clear();

    expect(snapshot().artifacts).toBeNull();
    expect(await coordinator().file("main.pdf")).toBeNull();
  } finally {
    await fixture.close();
  }
});

test("collaborator edits before and during a build mark it stale; older notifications cannot stale a current build", async () => {
  const root = await mkdtemp(join(tmpdir(), "stale-build-"));
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const engine: TestEngine = async () => {
    started.resolve();
    await release.promise;
    return output("good");
  };
  const runtime = createBuildsRuntime({
    path: join(root, "state.sqlite"),
    projectEngine: () => engine,
  });
  const projectId = crypto.randomUUID();
  const editorId = crypto.randomUUID();
  const coordinator = runtime.coordinator(projectId);
  const snapshot = () => coordinator.snapshot();
  const changed = (sequence: number) =>
    coordinator.changed({ editorId, sequence });
  const submit = (sequence: number) =>
    runtime.submit(
      projectId,
      { mainFile: "main.tex", version: "good" },
      { editor: { editorId, sequence } },
    );
  try {
    await changed(1);

    expect(snapshot().stale).toBe(true);

    await submit(2);
    await started.promise;
    await changed(3);
    release.resolve();
    for (
      let count = 0;
      count < 200 && snapshot().current?.status !== "succeeded";
      count++
    )
      await Bun.sleep(10);

    expect(snapshot().stale).toBe(true);

    await submit(4);
    for (
      let count = 0;
      count < 200 && snapshot().current?.status !== "succeeded";
      count++
    )
      await Bun.sleep(10);

    expect(snapshot().stale).toBe(false);

    await changed(3);

    expect(snapshot().stale).toBe(false);
  } finally {
    release.resolve();
    await runtime.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("a compiler that fails to save publishes nothing; retention removes old artifacts", async () => {
  const objects = new Map<string, StoredObject>();
  const persisted: { value: string | null } = { value: null };
  const memory = memoryStore(objects);
  // Sweep objects written in this same millisecond too.
  const store = { ...memory, keys: (prefix: string) => memory.keys(prefix) };
  const projectId = crypto.randomUUID();
  let fail = true;
  let runs = 0;
  const saving = savedOutputs(async () => output("atomic"), store, projectId);
  const options = {
    projectId,
    saved: null,
    save: (value: string) => {
      persisted.value = value;
    },
    schedule: async () => {},
    overflow: async () => {},
    store,
    debounceMs: 0,
    engine: async (...parameters: Parameters<typeof saving>) => {
      runs++;
      if (fail) throw new EngineError(new Error("Storage unavailable"), timing);
      return saving(...parameters);
    },
  };
  const core = new ProjectCoordinatorCore(options);
  try {
    const input = {
      engine: "pdflatex" as const,
      mainFile: "main.tex",
      version: "1",
      sources: [],
    };
    const id = crypto.randomUUID();
    // Each submission starts its build itself.
    const settled = async (count: number) => {
      while (runs < count || core.snapshot().current?.status === "running")
        await Bun.sleep(1);
    };
    await core.submit(id, { ...input }, "digest", "free");
    await settled(1);

    expect(core.snapshot().artifacts).toBeNull();
    expect(await core.artifact(id)).toBeNull();
    // The overflow queue retries a build the compiler could not finish.
    expect(core.snapshot().current).toMatchObject({ status: "queued" });

    fail = false;
    await core.submit(
      crypto.randomUUID(),
      { ...input, version: "2" },
      "next",
      "free",
    );
    await settled(2);

    expect(core.snapshot().artifacts?.files).toHaveLength(4);

    const maintenanceState = JSON.parse(persisted.value!);
    maintenanceState.maintenanceAt = Date.now() - 1;
    const maintenance = new ProjectCoordinatorCore({
      ...options,
      saved: JSON.stringify(maintenanceState),
    });
    await maintenance.wake();
    await maintenance.close();

    expect(
      [...objects.keys()].filter((key) => key.includes("/builds/")),
    ).toHaveLength(4);

    const saved = JSON.parse(persisted.value!);
    saved.lastActivity = Date.now() - 31 * 24 * 60 * 60_000;
    saved.maintenanceAt = Date.now() - 1;
    const expired = new ProjectCoordinatorCore({
      ...options,
      saved: JSON.stringify(saved),
    });
    await expired.wake();

    expect(expired.snapshot().artifacts).toBeNull();
    expect(objects.size).toBe(0);

    await expired.close();
  } finally {
    await core.close();
  }
});

test("the first failed compile exposes its full log without inventing a PDF", async () => {
  const root = await mkdtemp(join(tmpdir(), "first-failure-"));
  const rawLog = "full TeX log\n".repeat(10_000);
  const runtime = createBuildsRuntime({
    path: join(root, "state.sqlite"),
    // The compiler saves a failed build's log and lists it.
    projectEngine: (projectId, store) => async () => {
      const key = `projects/${projectId}/builds/${crypto.randomUUID()}/main.log`;
      await store.create(key, rawLog);
      throw new HttpError(
        422,
        "Bad TeX",
        "bounded summary",
        timing,
        undefined,
        [{ path: "main.log", key, sizeBytes: rawLog.length }],
      );
    },
  });
  const projectId = crypto.randomUUID();
  const coordinator = runtime.coordinator(projectId);
  try {
    await runtime.submit(projectId, { mainFile: "main.tex", version: "bad" });
    let state;
    for (let count = 0; count < 200; count++) {
      state = coordinator.snapshot();
      if (state.current?.status === "failed") break;
      await Bun.sleep(10);
    }

    expect(state?.latestBuild).toBeNull();
    expect(state?.artifacts?.pdf).toBeNull();
    expect(await new Response(await coordinator.file("main.log")).text()).toBe(
      rawLog,
    );
    expect(await coordinator.file("main.pdf")).toBeNull();
  } finally {
    await runtime.close();
    await rm(root, { recursive: true, force: true });
  }
});
