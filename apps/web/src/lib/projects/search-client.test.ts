import { expect, test } from "bun:test";

import { searchProject } from "./search";
import { createProjectSearchClient } from "./search-client";
import type {
  SearchWorkerRequest,
  SearchWorkerResponse,
} from "./search.worker";

function fakeSearchWorker(requests: SearchWorkerRequest[], fail = false) {
  const files = new Map<string, string>();
  const worker = {
    onmessage: null as ((event: { data: SearchWorkerResponse }) => void) | null,
    onerror: null as (() => void) | null,
    onmessageerror: null as (() => void) | null,
    terminated: false,
    terminate() {
      worker.terminated = true;
    },
    postMessage(data: SearchWorkerRequest) {
      requests.push(data);
      if (data.type === "sync") {
        const keep = new Set(data.paths);
        for (const path of files.keys()) {
          if (!keep.has(path)) files.delete(path);
        }
        for (const [path, text] of data.updates) files.set(path, text);
        return;
      }
      queueMicrotask(() => {
        if (fail) return worker.onerror?.();
        worker.onmessage?.({
          data: {
            id: data.id,
            result: searchProject(files, data.query, data.options),
          },
        });
      });
    },
  };
  return worker as unknown as Worker & { terminated: boolean };
}

test("syncs only changed files and runs searches in the worker", async () => {
  const requests: SearchWorkerRequest[] = [];
  const client = createProjectSearchClient(() => fakeSearchWorker(requests));
  client.sync([
    { path: "main.tex", text: "See \\ref{fig:one}\n" },
    { path: "chap.tex", text: "Another \\ref{fig:one}\n" },
  ]);
  const first = await client.search("fig:one");

  expect(first.total).toBe(2);

  // Sync with unchanged files sends no sync message.
  client.sync([
    { path: "main.tex", text: "See \\ref{fig:one}\n" },
    { path: "chap.tex", text: "Another \\ref{fig:one}\n" },
  ]);
  // Sync with one edited file sends only that file.
  client.sync([
    { path: "main.tex", text: "See \\ref{fig:two}\n" },
    { path: "chap.tex", text: "Another \\ref{fig:one}\n" },
  ]);
  const second = await client.search("fig:one");

  expect(second.total).toBe(1);

  const syncs = requests.filter(
    (req): req is Extract<SearchWorkerRequest, { type: "sync" }> =>
      req.type === "sync",
  );

  expect(syncs).toHaveLength(2);
  expect(syncs[1]?.updates).toEqual([["main.tex", "See \\ref{fig:two}\n"]]);

  client.dispose();
});
