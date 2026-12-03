import { LruCache } from "#/lib/editor/spelling/lru-cache";
import { createWorkerClient } from "#/lib/editor/worker-client";

import type { SpellingDialect } from "./languages";

/** A fix Harper suggests for a lint. */
export type ProseSuggestion = {
  /** `insert` adds the text after the lint's range. */
  kind: "replace" | "remove" | "insert";
  text: string;
};

/** A Harper lint in a run of prose, with UTF-16 offsets into the run. */
export type ProseLint = {
  from: number;
  to: number;
  /** Harper's lint kind, such as `Spelling`, `Typo` or `Grammar`. */
  kind: string;
  message: string;
  suggestions: ProseSuggestion[];
};

export type ProseRequest = {
  id: number;
  language: SpellingDialect;
  texts: string[];
};

export type ProseResponse =
  { id: number; lints: ProseLint[][] } | { id: number; error: string };

export type ProseChecker = {
  /** The lints of a text checked before, if they are still remembered. */
  cached(language: SpellingDialect, text: string): ProseLint[] | undefined;
  /**
   * Lints texts, which wait in a queue for the worker. Urgent texts, such as
   * the ones on screen, go first. Once `signal` aborts, texts nobody else is
   * waiting for leave the queue and the promise never settles.
   */
  lint(
    language: SpellingDialect,
    texts: readonly string[],
    options?: { urgent?: boolean; signal?: AbortSignal },
  ): Promise<ProseLint[][]>;
};

type Entry = {
  key: string;
  language: SpellingDialect;
  text: string;
  waiting: number;
  promise: Promise<ProseLint[]>;
  resolve: (lints: ProseLint[]) => void;
  reject: (error: Error) => void;
};

// Enough runs (paragraphs, captions, list items) for a large project.
const maxRuns = 20_000;
// Texts per worker request: small enough that urgent ones don't wait long.
const batchCharacters = 4_000;

/**
 * Talks to the Harper worker and remembers each run's lints per language, so
 * a lint pass sends only the runs that changed.
 */
export function createProseChecker(
  createWorker: () => Worker,
  limits = { runs: maxRuns },
): ProseChecker {
  const request = createWorkerClient<ProseRequest, ProseResponse>(
    createWorker,
    "The grammar checker failed to start.",
  );
  const results = new LruCache<string, ProseLint[]>(limits.runs);
  const entries = new Map<string, Entry>();
  // Queued entries in order; urgent ones first.
  const urgent = new Set<Entry>();
  const normal = new Set<Entry>();
  let busy = false;

  function entry(language: SpellingDialect, text: string, first: boolean) {
    const key = `${language}\u0000${text}`;
    let found = entries.get(key);
    if (!found) {
      let resolve!: Entry["resolve"];
      let reject!: Entry["reject"];
      const promise = new Promise<ProseLint[]>((yes, no) => {
        resolve = yes;
        reject = no;
      });
      // Nobody may be waiting when it fails; each pass handles its own.
      promise.catch(() => {});
      found = { key, language, text, waiting: 0, promise, resolve, reject };
      entries.set(key, found);
      normal.add(found);
    }
    if (first && normal.delete(found)) urgent.add(found);
    found.waiting++;
    return found;
  }

  function release(found: Entry) {
    if (--found.waiting > 0) return;
    if (urgent.delete(found) || normal.delete(found)) entries.delete(found.key);
  }

  function pump() {
    if (busy) return;
    const batch: Entry[] = [];
    let size = 0;
    fill: for (const queue of [urgent, normal])
      for (const next of queue) {
        if (size > batchCharacters) break fill;
        if (batch.length && next.language !== batch[0]?.language) continue;
        batch.push(next);
        size += next.text.length;
      }
    if (!batch.length) return;
    for (const sent of batch) if (!urgent.delete(sent)) normal.delete(sent);
    busy = true;
    const language = (batch[0] as Entry).language;
    request({ language, texts: batch.map(({ text }) => text) })
      .then((response) => {
        if ("error" in response) throw new Error(response.error);
        batch.forEach((sent, i) => {
          const lints = response.lints[i] ?? [];
          results.set(sent.key, lints);
          entries.delete(sent.key);
          sent.resolve(lints);
        });
      })
      .catch((cause: unknown) => {
        const error = cause instanceof Error ? cause : new Error(String(cause));
        for (const sent of batch) {
          entries.delete(sent.key);
          sent.reject(error);
        }
      })
      .finally(() => {
        busy = false;
        pump();
      });
  }

  return {
    cached(language, text) {
      return results.get(`${language}\u0000${text}`);
    },
    lint(language, texts, { urgent: first = false, signal } = {}) {
      if (signal?.aborted) return new Promise(() => {});
      const known: (ProseLint[] | undefined)[] = [];
      const waiting: Entry[] = [];
      for (const text of texts) {
        const lints = results.get(`${language}\u0000${text}`);
        known.push(lints);
        if (!lints) waiting.push(entry(language, text, first));
      }
      if (!waiting.length) return Promise.resolve(known as ProseLint[][]);
      pump();
      let released = false;
      const releaseAll = () => {
        if (released) return;
        released = true;
        for (const found of waiting) release(found);
      };
      signal?.addEventListener("abort", releaseAll, { once: true });
      const done = Promise.all(waiting.map(({ promise }) => promise)).then(
        (lints) => {
          let next = 0;
          return known.map((value) => value ?? (lints[next++] as ProseLint[]));
        },
      );
      done.then(releaseAll, releaseAll);
      return signal
        ? done.then((value) =>
            signal.aborted ? new Promise<never>(() => {}) : value,
          )
        : done;
    },
  };
}

let shared: ProseChecker | undefined;

/** The browser's grammar checker, which starts its worker on first use. */
export function browserProseChecker() {
  shared ??= createProseChecker(
    () =>
      new Worker(new URL("./harper.worker.ts", import.meta.url), {
        type: "module",
      }),
  );
  return shared;
}
