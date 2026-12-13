import type { ProjectSearchOptions, ProjectSearchResult } from "./search";
import type {
  SearchWorkerRequest,
  SearchWorkerResponse,
} from "./search.worker";

export type ProjectSearchClient = {
  /** Sends only added, removed, or changed files to the worker. */
  sync(entries: ReadonlyArray<{ path: string; text: string }>): void;
  /** Runs `searchProject` inside the worker. */
  search(
    query: string,
    options?: ProjectSearchOptions,
  ): Promise<ProjectSearchResult>;
  /** Terminates the worker and rejects any pending searches. */
  dispose(): void;
};

const emptyResult: ProjectSearchResult = {
  files: [],
  total: 0,
  truncated: false,
};

/**
 * Manages a dedicated search Web Worker, caching file contents inside the
 * worker so typing in the search box sends only the query and options.
 */
export function createProjectSearchClient(
  createWorker: () => Worker,
): ProjectSearchClient {
  let worker: Worker | undefined;
  let nextId = 1;
  const known = new Map<string, string>();
  const sent = new Map<string, string>();
  const pending = new Map<
    number,
    {
      resolve: (result: ProjectSearchResult) => void;
      reject: (error: Error) => void;
    }
  >();

  function failAll(message: string) {
    const error = new Error(message);
    for (const entry of pending.values()) entry.reject(error);
    pending.clear();
  }

  function stop() {
    worker?.terminate();
    worker = undefined;
    sent.clear();
  }

  function ensureWorker() {
    if (worker) return worker;
    const instance = createWorker();
    worker = instance;
    instance.onmessage = ({ data }: MessageEvent<SearchWorkerResponse>) => {
      if (worker !== instance) return;
      const entry = pending.get(data.id);
      if (!entry) return;
      pending.delete(data.id);
      entry.resolve(data.result);
    };
    instance.onerror = instance.onmessageerror = () => {
      if (worker !== instance) return;
      stop();
      failAll("The project search worker failed.");
    };
    // Seed the fresh worker with every known file.
    if (known.size > 0) {
      const paths = [...known.keys()];
      const updates = [...known.entries()];
      for (const [path, text] of updates) sent.set(path, text);
      instance.postMessage({
        type: "sync",
        paths,
        updates,
      } satisfies SearchWorkerRequest);
    }
    return instance;
  }

  return {
    sync(entries) {
      const nextPaths: string[] = [];
      const keep = new Set<string>();
      const updates: Array<[string, string]> = [];
      for (const { path, text } of entries) {
        nextPaths.push(path);
        keep.add(path);
        known.set(path, text);
        if (worker && sent.get(path) !== text) {
          updates.push([path, text]);
          sent.set(path, text);
        }
      }
      let removed = false;
      for (const path of known.keys()) {
        if (!keep.has(path)) {
          known.delete(path);
          if (sent.delete(path)) removed = true;
        }
      }
      if (worker && (updates.length > 0 || removed)) {
        worker.postMessage({
          type: "sync",
          paths: nextPaths,
          updates,
        } satisfies SearchWorkerRequest);
      }
    },
    search(query, options = {}) {
      if (!query || query.includes("\n") || query.includes("\r")) {
        return Promise.resolve(emptyResult);
      }
      const instance = ensureWorker();
      const id = nextId++;
      return new Promise<ProjectSearchResult>((resolve, reject) => {
        pending.set(id, { resolve, reject });
        instance.postMessage({
          type: "search",
          id,
          query,
          options,
        } satisfies SearchWorkerRequest);
      });
    },
    dispose() {
      stop();
      failAll("The project search worker was closed.");
    },
  };
}
