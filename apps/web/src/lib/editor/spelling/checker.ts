import { createWorkerClient } from "#lib/editor/worker-client.ts";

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
  /**
   * Extracts prose runs and lints a LaTeX document inside the worker, returning
   * source-mapped diagnostics without running prose extraction on the main thread.
   */
  checkDocument(options: DocumentCheckOptions): Promise<DocumentCheckResult>;
  /** Releases cached worker state for a closed editor document. */
  closeDocument(docId: number): void;
};

/** Talks to the Harper worker. */
export function createProseChecker(createWorker: () => Worker): ProseChecker {
  const request = createWorkerClient<ProseRequest, ProseResponse>(
    createWorker,
    "The grammar checker failed to start.",
  );
  return {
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
