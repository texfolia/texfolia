import { describe, expect, test } from "bun:test";

import type { SyncTexWorkerRequest, SyncTexWorkerResponse } from "./synctex";
import { createSyncTexClient } from "./synctex-client";
import {
  createSyncTexWorkerHandler,
  type SyncTexFetch,
} from "./synctex.worker";

const fixture = await Bun.file(
  new URL("../../../../test/fixtures/synctex/main.synctex", import.meta.url),
).text();
const paths = ["main.tex", "chapters/one.tex", "appendices/one.tex"];

function createMockWorker(fetchImpl: SyncTexFetch) {
  const worker: {
    onmessage: ((event: { data: SyncTexWorkerResponse }) => void) | null;
    onerror: (() => void) | null;
    onmessageerror: (() => void) | null;
    terminated: boolean;
    postMessage: (message: SyncTexWorkerRequest) => void;
    terminate: () => void;
  } = {
    onmessage: null,
    onerror: null,
    onmessageerror: null,
    terminated: false,
    postMessage(message) {
      if (worker.terminated) return;
      void handle(message);
    },
    terminate() {
      worker.terminated = true;
    },
  };
  const handle = createSyncTexWorkerHandler((response) => {
    if (!worker.terminated) worker.onmessage?.({ data: response });
  }, fetchImpl);
  return worker;
}

describe("SyncTeX worker client", () => {
  test("loads gzip sidecar in worker, caches per URL, and serves forward/inverse RPCs", async () => {
    let fetches = 0;
    const workers: ReturnType<typeof createMockWorker>[] = [];
    const client = createSyncTexClient(() => {
      const worker = createMockWorker(async () => {
        fetches++;
        return new Response(Bun.gzipSync(fixture));
      });
      workers.push(worker);
      return worker as unknown as Worker;
    });

    // Worker is not started until first use.
    expect(workers).toHaveLength(0);

    // Lazy load triggered by first forward jump.
    const box = await client.forward(
      "https://example.test/build-1/main.synctex.gz",
      paths,
      "appendices/one.tex",
      2,
    );

    expect(workers).toHaveLength(1);
    expect(fetches).toBe(1);
    expect(box?.page).toBe(2);
    expect(box?.path).toBe("appendices/one.tex");

    if (!box) throw new Error("Expected forward lookup result");

    // Repeated load and inverse lookup for the same URL reuse the cached worker index.
    expect(
      await client.load("https://example.test/build-1/main.synctex.gz", paths),
    ).toBe(true);

    const inverse = await client.inverse(
      "https://example.test/build-1/main.synctex.gz",
      paths,
      2,
      box.x + box.width / 2,
      box.y + box.height / 2,
    );

    expect(fetches).toBe(1);
    expect(inverse).toMatchObject({ path: "appendices/one.tex", line: 2 });

    client.terminate();

    expect(workers[0]?.terminated).toBe(true);
  });

  test("deduplicates concurrent loads and replaces index on newer build", async () => {
    let fetches = 0;
    const client = createSyncTexClient(
      () =>
        createMockWorker(async (input) => {
          fetches++;
          const url = String(input);
          if (url.includes("corrupt")) return new Response("not synctex");
          if (url.includes("503")) return new Response(null, { status: 503 });
          return new Response(fixture);
        }) as unknown as Worker,
    );

    const [a, b] = await Promise.all([
      client.load("https://example.test/build-1/main.synctex", paths),
      client.load("https://example.test/build-1/main.synctex", paths),
    ]);

    expect(a).toBe(true);
    expect(b).toBe(true);
    expect(fetches).toBe(1);

    // Corrupt build clears previous valid index.
    expect(
      await client.load("https://example.test/corrupt/main.synctex", paths),
    ).toBe(false);
    expect(
      await client.forward(
        "https://example.test/corrupt/main.synctex",
        paths,
        "main.tex",
        3,
      ),
    ).toBeNull();

    // Unavailable build also returns false cleanly.
    expect(
      await client.load("https://example.test/503/main.synctex", paths),
    ).toBe(false);

    // Subsequent valid build works again.
    expect(
      await client.load("https://example.test/build-2/main.synctex", paths),
    ).toBe(true);
    expect(
      (
        await client.forward(
          "https://example.test/build-2/main.synctex",
          paths,
          "chapters/one.tex",
          2,
        )
      )?.page,
    ).toBe(1);

    client.terminate();
  });

  test("restarts worker after failure", async () => {
    const workers: ReturnType<typeof createMockWorker>[] = [];
    const client = createSyncTexClient(() => {
      const worker = createMockWorker(async () => new Response(fixture));
      workers.push(worker);
      return worker as unknown as Worker;
    });

    expect(
      await client.load("https://example.test/build-1/main.synctex", paths),
    ).toBe(true);
    expect(workers).toHaveLength(1);

    // Simulate worker crash.
    workers[0]?.onerror?.();

    expect(workers[0]?.terminated).toBe(true);

    // Next request spawns a fresh worker and succeeds.
    expect(
      await client.load("https://example.test/build-1/main.synctex", paths),
    ).toBe(true);
    expect(workers).toHaveLength(2);

    client.terminate();
  });
});
