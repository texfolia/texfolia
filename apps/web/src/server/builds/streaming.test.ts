import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  createCompilerFixture,
  fixtureResponse,
} from "../../../test/builds/compiler-fixture";
import type { ObjectStore } from "../../lib/builds/types";
import { createCompilerEngine } from "./compiler";
import { createBuildsRuntime } from "./runtime.testing";

// A viewer that waits for the PDF, leaves, or asks after its first bytes arrived.
for (const scenario of ["waiting", "disconnected", "late"] as const) {
  test(`PDF reaches a ${scenario} viewer before the result, and publication stays atomic`, async () => {
    const root = await mkdtemp(join(tmpdir(), "streaming-"));
    const path = join(root, "store.sqlite");
    const projectId = crypto.randomUUID();
    const release = Promise.withResolvers<void>();
    const firstRead = Promise.withResolvers<void>();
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
      let pulls = 0;
      return new Response(
        new ReadableStream<Uint8Array>(
          {
            async pull(controller) {
              if (pulls++ === 0) {
                controller.enqueue(bytes.slice(0, split));
                return;
              }
              // The engine has taken the whole PDF entry.
              firstRead.resolve();
              await release.promise;
              tailArrived = true;
              controller.enqueue(bytes.slice(split));
              controller.close();
            },
          },
          { highWaterMark: 0 },
        ),
        { headers: response.headers },
      );
    }, save);
    const runtime = createBuildsRuntime({
      path,
      projectEngine: (owner, coordinatorStore) => {
        store = coordinatorStore;
        return createCompilerEngine({
          projectId: owner,
          fetch: compiler.fetch,
        });
      },
    });
    const coordinator = runtime.coordinator(projectId);
    const submit = async (mainFile: string) => {
      const id = crypto.randomUUID();

      expect((await runtime.submit(projectId, { mainFile }, { id })).ok).toBe(
        true,
      );

      return id;
    };
    const terminal = async () => {
      for (let attempt = 0; attempt < 300; attempt++) {
        const state = coordinator.snapshot();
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
      if (scenario === "late") await firstRead.promise;
      const preview = await coordinator.preview(
        id,
        new AbortController().signal,
      );

      expect(preview.status).toBe(200);
      expect(preview.headers.get("Content-Type")).toBe("application/pdf");

      if (scenario === "disconnected") await preview.body!.cancel();
      else expect(await preview.text()).toBe(pdf);

      expect(tailArrived).toBe(false);

      const before = coordinator.snapshot();

      expect(before.current?.status).toBe("running");
      expect(before.artifacts).toEqual(baseline.artifacts);
      expect(before.latestBuild).toEqual(baseline.latestBuild);
      expect(await coordinator.artifact(id)).toBeNull();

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
