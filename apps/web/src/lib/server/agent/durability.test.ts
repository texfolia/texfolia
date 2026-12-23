import { afterAll, beforeAll, expect, test } from "bun:test";

import { convertV4MiniflareOptions, Miniflare } from "miniflare";

import { readUntil } from "./testing.ts";

let worker: Miniflare;
let url: URL;

beforeAll(async () => {
  const { outputs } = await Bun.build({
    entrypoints: [`${import.meta.dir}/testing-worker.ts`],
    external: ["cloudflare:workers", "node:*"],
  });
  worker = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: await outputs[0]!.text(),
      compatibilityDate: "2026-10-31",
      compatibilityFlags: ["nodejs_compat"],
      durableObjects: {
        STREAMS: { className: "StreamObject", useSQLite: true },
        RUNS: { className: "ScriptedRuns", useSQLite: true },
      },
    }),
  );
  url = await worker.ready;
});

afterAll(() => worker.dispose());

test("a run goes on without its reader, who can follow the rest later", async () => {
  const { lastEventId, leave } = await readUntil(await fetch(url), "Hello");
  await leave();

  const rest = await fetch(url, {
    headers: { "Last-Event-ID": lastEventId!, "X-Run-Id": "run" },
  });
  const events = await rest.text();
  expect(events).toContain(" again");
  expect(events).toContain("RUN_FINISHED");
  expect(events).not.toContain('"Hello"');
});
