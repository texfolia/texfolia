import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  createCompilerFixture,
  fixtureResponse,
} from "../../../test/builds/compiler-fixture";
import { createBuildsRuntime } from "../../../test/builds/runtime";
import { createCompilerEngine } from "./compiler";
import { coordinatorSnapshotSchema } from "./coordinator";
import type { ObjectStore } from "./types";

for (const scenario of ["none", "disconnected"] as const) {
  test(`PDF reaches its viewer before the result; ${scenario} keeps publication atomic`, async () => {
    const root = await mkdtemp(join(tmpdir(), "streaming-"));
    const path = join(root, "store.sqlite");
    const projectId = crypto.randomUUID();
    const release = Promise.withResolvers<void>();
    let tailArrived = false;
    const pdf = "%PDF-streamed";
    let store: ObjectStore | undefined;
    const save = async (key: string, bytes: Uint8Array) => {
      await store!.create(key, bytes);
    };
    const compiler = createCompilerFixture(async (request) => {
      if (request.job.mainFile === "baseline.tex")
        return {
          pdf: "%PDF-baseline",
          log: "baseline log",
          files: { "main.aux": "aux" },
        };
      const response = await fixtureResponse(
        request,
        { pdf, log: "stream log", files: { "main.aux": "aux" } },
        save,
      );
      const bytes = new Uint8Array(await response.arrayBuffer());
      // The PDF entry: its header block and one padded content block.
      const split = 1024;
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(bytes.slice(0, split));
            void release.promise.then(() => {
              tailArrived = true;
              controller.enqueue(bytes.slice(split));
              controller.close();
            });
          },
        }),
        { headers: response.headers },
      );
    }, save);
    const runtime = createBuildsRuntime({
      path,
      projectEngine: (owner, coordinatorStore) => {
        store = coordinatorStore;
        return createCompilerEngine({
          projectId: owner,
          store: coordinatorStore,
          fetch: compiler.fetch,
        });
      },
    });
    const request = (suffix: string, init?: RequestInit) =>
      runtime.fetch(
        new Request(`http://local/projects/${projectId}${suffix}`, init),
      );
    const snapshot = async () =>
      coordinatorSnapshotSchema.parse(await (await request("")).json());
    const submit = async (mainFile: string) => {
      const id = crypto.randomUUID();
      const response = await request("/compile", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Compilation-Id": id },
        body: JSON.stringify({ mainFile }),
      });
      expect(response.status).toBe(202);
      return id;
    };
    const terminal = async () => {
      for (let attempt = 0; attempt < 300; attempt++) {
        const state = await snapshot();
        if (
          state.current?.status === "succeeded" ||
          state.current?.status === "failed"
        )
          return state;
        await Bun.sleep(10);
      }
      throw new Error("Compile did not finish");
    };
    const db = new Database(path);
    try {
      await submit("baseline.tex");
      const baseline = await terminal();
      const id = await submit("main.tex");
      const preview = await request(`/jobs/${id}/pdf`);
      expect(preview.status).toBe(200);
      expect(preview.headers.get("Content-Type")).toBe("application/pdf");
      if (scenario === "disconnected") await preview.body!.cancel();
      else expect(await preview.text()).toBe(pdf);
      expect(tailArrived).toBe(false);
      const before = await snapshot();
      expect(before.current?.status).toBe("running");
      expect(before.artifacts).toEqual(baseline.artifacts);
      expect(before.latestBuild).toEqual(baseline.latestBuild);
      expect((await request(`/compilations/${id}.pdf`)).status).toBe(404);
      release.resolve();
      const after = await terminal();
      expect(after.current?.timing?.firstPdfByteMs).toBeNumber();
      expect(after.current!.timing!.firstPdfByteMs!).toBeLessThan(
        after.current!.timing!.engineRequestMs,
      );
      const { startedAt, firstPdfAt, engineFinishedAt, publishedAt } =
        after.current!.timing!;
      const instants = [startedAt, firstPdfAt, engineFinishedAt, publishedAt];
      expect(instants.every((value) => typeof value === "string")).toBe(true);
      const times = instants.map((value) => Date.parse(value!));
      expect(times).toEqual([...times].sort((a, b) => a - b));
      expect(after.current?.status).toBe("succeeded");
      expect(after.latestBuild?.id).toBe(id);
      expect(after.artifacts?.id).toBe(id);
      expect(after.artifacts?.files.map((file) => file.path).sort()).toEqual([
        "main.aux",
        "main.log",
        "main.pdf",
      ]);
    } finally {
      release.resolve();
      await runtime.close();
      db.close();
      await rm(root, { recursive: true, force: true });
    }
  });
}
