import { LruCache } from "~/features/editor/spelling/lru-cache";
import { createWorkerClient } from "~/features/editor/worker-client";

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

/** A Harper lint mapped back to UTF-16 source offsets in the LaTeX file. */
export type SourceProseDiagnostic = {
  from: number;
  to: number;
  problem: string;
  kind: string;
  message: string;
  /** Whether the source range reads identically to the extracted prose run. */
  exact: boolean;
  suggestions: ProseSuggestion[];
};

/** One incremental UTF-16 replacement sent to the Harper worker. */
export type ProseTextDelta = {
  from: number;
  to: number;
  insert: string;
};

export type DocumentCheckOptions = {
  docId: number;
  language: SpellingDialect;
  grammar: boolean;
  /** Sent on initial sync or after a worker restart; omitted when sending deltas or continuing. */
  text?: string;
  /** Incremental UTF-16 deltas since the last sync for `docId`. */
  changes?: ProseTextDelta[];
  viewportFrom: number;
  viewportTo: number;
  urgentOnly: boolean;
  signal?: AbortSignal;
};

export type DocumentCheckResult = {
  diagnostics: SourceProseDiagnostic[];
  hasMore: boolean;
  /** True when the worker had no cached document for `docId` (e.g. after a restart). */
  needsFullText?: boolean;
};

export type ProseRequest =
  | {
      id: number;
      language: SpellingDialect;
      texts: string[];
    }
  | {
      id: number;
      type: "check-document";
      docId: number;
      language: SpellingDialect;
      grammar: boolean;
      text?: string;
      changes?: ProseTextDelta[];
      viewportFrom: number;
      viewportTo: number;
      urgentOnly: boolean;
    }
  | {
      id: number;
      type: "cancel-document";
      docId: number;
    }
  | {
      id: number;
      type: "close-document";
      docId: number;
    };

export type ProseResponse =
  | { id: number; lints: ProseLint[][] }
  | {
      id: number;
      diagnostics: SourceProseDiagnostic[];
      hasMore: boolean;
      needsFullText?: boolean;
    }
  | { id: number; cancelled: true }
  | { id: number; closed: true }
  | { id: number; error: string };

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
  /**
   * Extracts prose runs and lints a LaTeX document inside the worker, returning
   * source-mapped diagnostics without running prose extraction on the main thread.
   */
  checkDocument(options: DocumentCheckOptions): Promise<DocumentCheckResult>;
  /** Releases cached worker state for a closed editor document. */
  closeDocument(docId: number): void;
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
        if (!("lints" in response))
          throw new Error("Unexpected response from grammar checker.");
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
    checkDocument({ signal, ...options }) {
      if (signal?.aborted) return new Promise(() => {});
      const onAbort = () => {
        void request({
          type: "cancel-document",
          docId: options.docId,
        }).catch(() => {});
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      const done = request({
        type: "check-document",
        ...options,
      })
        .then((response) => {
          if ("error" in response) throw new Error(response.error);
          if (!("diagnostics" in response))
            throw new Error("Unexpected response from grammar checker.");
          return {
            diagnostics: response.diagnostics,
            hasMore: response.hasMore,
            ...(response.needsFullText && { needsFullText: true }),
          };
        })
        .finally(() => {
          signal?.removeEventListener("abort", onAbort);
        });
      return signal
        ? done.then((value) =>
            signal.aborted ? new Promise<never>(() => {}) : value,
          )
        : done;
    },
    closeDocument(docId) {
      void request({ type: "close-document", docId }).catch(() => {});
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
