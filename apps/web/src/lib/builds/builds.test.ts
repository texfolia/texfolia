import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { unknownEngineTiming } from "@texfolia/contracts";

import { fill, streamed, type TestEngine } from "../../../test/builds/engine";
import { createBuildsRuntime } from "../../../test/builds/runtime";
import {
  memorySources,
  memoryStore,
  sourceText,
  type StoredObject,
} from "../../../test/builds/stores";
import {
  coordinatorSnapshotSchema,
  ProjectCoordinatorCore,
} from "./coordinator";
import { HttpError, type ObjectStore } from "./types";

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
  cacheArchive: encode(`archive-${text}`),
  files: {
    "main.pdf": encode(`%PDF-${text}`),
    "main.log": encode(`log-${text}`),
    "main.aux": encode(`aux-${text}`),
    "nested/custom.bin": new Uint8Array([0, 1, 2, 255]),
  },
});

async function createBuildFixture() {
  const root = await mkdtemp(join(tmpdir(), "builds-"));
  const path = join(root, "store.sqlite");
  const projectId = crypto.randomUUID();
  const calls: { text: string; clean: boolean }[] = [];
  const engine: TestEngine = async (project, context) => {
    const text = await sourceText(project, context);
    calls.push({ text, clean: context.clean ?? false });
    if (project.engine !== "pdflatex")
      return { ...output(text), timing: { ...timing, engine: project.engine } };
    if (text === "broken")
      throw new HttpError(422, "Bad TeX", "new failure log", timing);
    if (text === "cache fails" && !context.clean)
      throw new HttpError(422, "Bad cache", "bad cache", timing);
    return text === "foreign engine"
      ? { ...output(text), timing: { ...timing, engine: "unknown" } }
      : output(text);
  };
  let runtime = createBuildsRuntime({
    path,
    projectEngine: () => engine,
  });
  const request = (suffix: string, init?: RequestInit) =>
    runtime.fetch(
      new Request(`http://local/projects/${projectId}${suffix}`, init),
    );
  const snapshot = async () =>
    coordinatorSnapshotSchema.parse(await (await request("")).json());
  async function compile(
    text: string,
    clean = false,
    engine?: "pdflatex" | "xelatex" | "lualatex",
  ) {
    const id = crypto.randomUUID();
    expect(
      (
        await request("/compile", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Compilation-Id": id,
            "X-Build-User": "Ada",
            "X-Clean-Build": clean ? "1" : "0",
          },
          body: JSON.stringify({
            ...(engine ? { engine } : {}),
            mainFile: "main.tex",
            files: { "main.tex": text },
          }),
        })
      ).status,
    ).toBe(202);
    for (let count = 0; count < 200; count++) {
      const state = await snapshot();
      if (
        state.current?.id === id &&
        ["succeeded", "failed"].includes(state.current.status)
      )
        return state;
      await Bun.sleep(10);
    }
    throw new Error("Compile did not finish");
  }
  const file = (path: string) =>
    request(`/build/files?path=${encodeURIComponent(path)}`);
  return {
    path,
    projectId,
    calls,
    request,
    snapshot,
    compile,
    file,
    async restart() {
      await runtime.close();
      runtime = createBuildsRuntime({
        path,
        projectEngine: () => engine,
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
  const { compile, snapshot, file, calls, request } = fixture;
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
    expect((await snapshot()).stale).toBe(false);
    good = await refreshing;
    const firstId = good.artifacts!.id;
    const failed = await compile("broken");
    expect(failed.current?.status).toBe("failed");
    expect(failed.latestBuild?.id).toBe(firstId);
    expect(failed.stale).toBe(true);
    expect(await (await file("main.pdf")).text()).toBe("%PDF-first");
    expect(await (await file("main.aux")).text()).toBe("aux-first");
    expect(await (await file("main.log")).text()).toBe("new failure log");
    expect(
      calls.filter((call) => call.text === "broken").map((call) => call.clean),
    ).toEqual([false, true]);
    expect(
      (await request("/build/files?path=../../other-project/main.pdf")).status,
    ).toBe(404);
    expect(
      (await request("/build/files?path=main.pdf&version=old")).status,
    ).toBe(404);
    // Only a file named by its version can be kept, and only privately.
    const { key } = good.artifacts!.files.find(
      ({ path }) => path === "main.pdf",
    )!;
    const cacheControl = async (path: string) =>
      (await request(path)).headers.get("Cache-Control");
    expect(
      await cacheControl(
        `/build/files?path=main.pdf&version=${encodeURIComponent(key)}`,
      ),
    ).toBe("private, max-age=31536000, immutable");
    expect(await cacheControl("/build/files?path=main.pdf&version=")).toBe(
      "no-store",
    );
    expect(
      (await request("/build/files?path=main.aux", { method: "DELETE" }))
        .status,
    ).toBe(404);
    await fixture.restart();
    expect(await (await file("main.pdf")).text()).toBe("%PDF-first");
    await compile("recovered");
    expect(calls.at(-1)?.clean).toBe(true);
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

test("a project that switches engine starts from scratch, both ways", async () => {
  const fixture = await createBuildFixture();
  const { compile, calls } = fixture;
  try {
    await compile("pdflatex");
    await compile("pdflatex again");
    expect(calls.at(-1)).toEqual({ text: "pdflatex again", clean: false });
    await compile("xelatex", false, "xelatex");
    expect(calls.at(-1)).toEqual({ text: "xelatex", clean: true });
    await compile("xelatex again", false, "xelatex");
    expect(calls.at(-1)).toEqual({ text: "xelatex again", clean: false });
    await compile("back to pdflatex");
    expect(calls.at(-1)).toEqual({ text: "back to pdflatex", clean: true });
  } finally {
    await fixture.close();
  }
});

test("engine changes invalidate the cache and cleanup removes old build generations", async () => {
  const fixture = await createBuildFixture();
  const { compile, calls, path, projectId, request, snapshot, file } = fixture;
  try {
    const first = await compile("first");
    const firstId = first.artifacts!.id;
    await compile("foreign engine");
    await compile("after engine change");
    expect(calls.at(-1)?.clean).toBe(true);
    expect((await request(`/compilations/${firstId}.pdf`)).status).toBe(404);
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
    const archive = db
      .query<{ body: Uint8Array }, [string]>(
        "SELECT body FROM objects WHERE key = ?",
      )
      .get(`projects/${projectId}/cache.tar.zst`);
    expect(new TextDecoder().decode(archive?.body)).toBe(
      "archive-after engine change",
    );
    db.close();
    await fixture.restart();
    expect((await request("/build", { method: "DELETE" })).status).toBe(204);
    expect((await snapshot()).artifacts).toBeNull();
    expect((await file("main.pdf")).status).toBe(404);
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
  const request = (suffix: string, init?: RequestInit) =>
    runtime.fetch(
      new Request(`http://local/projects/${projectId}${suffix}`, init),
    );
  const snapshot = async () =>
    coordinatorSnapshotSchema.parse(await (await request("")).json());
  const changed = (sequence: number) =>
    request("/changed", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ editorId, sequence }),
    });
  try {
    await changed(1);
    expect((await snapshot()).stale).toBe(true);
    await request("/compile", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Editor-Id": editorId,
        "X-Editor-Sequence": "2",
      },
      body: JSON.stringify({ files: { "main.tex": "good" } }),
    });
    await started.promise;
    await changed(3);
    release.resolve();
    for (
      let count = 0;
      count < 200 && (await snapshot()).current?.status !== "succeeded";
      count++
    )
      await Bun.sleep(10);
    expect((await snapshot()).stale).toBe(true);
    await request("/compile", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Editor-Id": editorId,
        "X-Editor-Sequence": "4",
      },
      body: JSON.stringify({ files: { "main.tex": "good" } }),
    });
    for (
      let count = 0;
      count < 200 && (await snapshot()).current?.status !== "succeeded";
      count++
    )
      await Bun.sleep(10);
    expect((await snapshot()).stale).toBe(false);
    await changed(3);
    expect((await snapshot()).stale).toBe(false);
  } finally {
    release.resolve();
    await runtime.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("publication stays atomic through a storage failure; retention removes abandoned and active artifacts", async () => {
  const objects = new Map<string, StoredObject>();
  const drafts = new Map<string, Uint8Array>();
  const persisted: { value: string | null } = { value: null };
  const pause = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let writes = 0;
  let fail = true;
  const memory = memoryStore(objects);
  const store: ObjectStore = {
    ...memory,
    upload(key, size, options) {
      const upload = memory.upload(key, size, options);
      if (!key.includes("/builds/") || ++writes !== 2 || !fail) return upload;
      pause.resolve();
      return {
        body: upload.body,
        saved: release.promise.then(() => {
          throw new Error("Storage unavailable");
        }),
      };
    },
    // Sweep objects written in this same millisecond too.
    keys: (prefix) => memory.keys(prefix),
  };
  const options = {
    projectId: crypto.randomUUID(),
    saved: null,
    save: (value: string) => {
      persisted.value = value;
    },
    schedule: async () => {},
    overflow: async () => {},
    store,
    sources: memorySources(new Map(), drafts),
    engine: streamed(async () => output("atomic")),
  };
  const core = new ProjectCoordinatorCore(options);
  try {
    const id = crypto.randomUUID();
    await core.submit(
      id,
      {
        engine: "pdflatex",
        mainFile: "main.tex",
        files: { "main.tex": "atomic" },
      },
      "digest",
      "free",
    );
    await Bun.sleep(310);
    const running = core.wake();
    await pause.promise;
    expect(core.snapshot().artifacts).toBeNull();
    expect(await core.artifact(id)).toBeNull();
    release.resolve();
    await running;
    expect(core.snapshot().artifacts).toBeNull();
    expect(core.snapshot().current).toMatchObject({ status: "failed" });
    fail = false;
    await core.submit(
      crypto.randomUUID(),
      {
        engine: "pdflatex",
        mainFile: "main.tex",
        files: { "main.tex": "atomic" },
      },
      "digest",
      "free",
    );
    await Bun.sleep(310);
    await core.wake();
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
    expect(drafts.size).toBe(0);
    await expired.close();
  } finally {
    release.resolve();
    await core.close();
  }
});

test("the first failed compile exposes its full log without inventing a PDF", async () => {
  const root = await mkdtemp(join(tmpdir(), "first-failure-"));
  const rawLog = "full TeX log\n".repeat(10_000);
  const engine: TestEngine = async (_project, { artifacts }) => {
    await fill(artifacts.file("main.log", rawLog.length), rawLog);
    throw new HttpError(422, "Bad TeX", "bounded summary", timing);
  };
  const runtime = createBuildsRuntime({
    path: join(root, "state.sqlite"),
    projectEngine: () => engine,
  });
  const projectId = crypto.randomUUID();
  const request = (suffix: string, init?: RequestInit) =>
    runtime.fetch(
      new Request(`http://local/projects/${projectId}${suffix}`, init),
    );
  try {
    await request("/compile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ files: { "main.tex": "bad" } }),
    });
    let state;
    for (let count = 0; count < 200; count++) {
      state = coordinatorSnapshotSchema.parse(await (await request("")).json());
      if (state.current?.status === "failed") break;
      await Bun.sleep(10);
    }
    expect(state?.latestBuild).toBeNull();
    expect(state?.artifacts?.pdf).toBeNull();
    expect(await (await request("/build/files?path=main.log")).text()).toBe(
      rawLog,
    );
    expect((await request("/build/files?path=main.pdf")).status).toBe(404);
  } finally {
    await runtime.close();
    await rm(root, { recursive: true, force: true });
  }
});
