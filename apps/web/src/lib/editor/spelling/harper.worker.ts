import {
  ProseDocument,
  type ProseRun,
  proseRuns,
  proseRunSource,
} from "@texfolia/latex-prose";
import { Dialect, LocalLinter, SuggestionKind } from "harper.js";
import { binary } from "harper.js/binary";

import type {
  ProseLint,
  ProseRequest,
  ProseResponse,
  ProseSuggestion,
  ProseTextDelta,
  SourceProseDiagnostic,
} from "./checker";
import type { SpellingDialect } from "./languages";
import { LruCache } from "./lru-cache";

const dialects: Record<SpellingDialect, Dialect> = {
  "en-US": Dialect.American,
  "en-GB": Dialect.British,
  "en-CA": Dialect.Canadian,
};

// Harper's binary loads on the first request and stays for the worker's life.
let current: { dialect: SpellingDialect; linter: LocalLinter } | undefined;

async function harper(dialect: SpellingDialect) {
  if (!current) {
    const linter = new LocalLinter({ binary, dialect: dialects[dialect] });
    await linter.setup();
    current = { dialect, linter };
  } else if (current.dialect !== dialect) {
    await current.linter.setDialect(dialects[dialect]);
    current.dialect = dialect;
  }
  return current.linter;
}

function mapSuggestionKind(kind: SuggestionKind): ProseSuggestion["kind"] {
  if (kind === SuggestionKind.Remove) return "remove";
  if (kind === SuggestionKind.InsertAfter) return "insert";
  return "replace";
}

/** Lints one run of prose, with UTF-16 offsets into it. */
export async function lintText(
  linter: LocalLinter,
  text: string,
): Promise<ProseLint[]> {
  const lints = await linter.lint(text, { language: "plaintext" });
  return lints.map((lint) => {
    try {
      const span = lint.span();
      const suggestions: ProseSuggestion[] = lint
        .suggestions()
        .map((suggestion) => {
          try {
            return {
              kind: mapSuggestionKind(suggestion.kind()),
              text: suggestion.get_replacement_text(),
            };
          } finally {
            suggestion.free();
          }
        });
      return {
        from: span.start,
        to: span.end,
        kind: lint.lint_kind(),
        message: lint.message(),
        suggestions,
      };
    } finally {
      lint.free();
    }
  });
}

const maxSuggestions = 5;
const urgentMargin = 4_000;
const spellingKinds = new Set(["Spelling", "Typo"]);
const runCache = new LruCache<string, ProseLint[]>(20_000);
const documents = new Map<
  number,
  { prose: ProseDocument; text: string; runs: ProseRun[] }
>();
const generations = new Map<number, number>();

function bumpGeneration(docId: number): number {
  const next = (generations.get(docId) ?? 0) + 1;
  generations.set(docId, next);
  return next;
}

function applyTextDeltas(text: string, changes: readonly ProseTextDelta[]) {
  let next = text;
  for (const { from, to, insert } of changes) {
    next = next.slice(0, from) + insert + next.slice(to);
  }
  return next;
}

/**
 * Applies incoming text or delta updates synchronously in arrival order so
 * cancelling/superseding a queued check never drops a delta.
 */
function syncDocumentState(
  request: Extract<ProseRequest, { type: "check-document" }>,
): boolean {
  let state = documents.get(request.docId);
  if (request.text !== undefined) {
    if (state) {
      if (state.text !== request.text) {
        state.prose.setText(request.text);
        state.text = request.text;
        state.runs = proseRuns(state.prose);
      }
    } else {
      const prose = new ProseDocument(request.text, { mode: "check" });
      state = { prose, text: request.text, runs: proseRuns(prose) };
      documents.set(request.docId, state);
    }
    return true;
  }
  if (request.changes && request.changes.length > 0) {
    if (!state) return false;
    const nextText = applyTextDeltas(state.text, request.changes);
    if (nextText !== state.text) {
      state.prose.setText(nextText);
      state.text = nextText;
      state.runs = proseRuns(state.prose);
    }
    return true;
  }
  return state !== undefined;
}

/** Whether a flagged word is worth reporting: acronyms and numbers aren't. */
function checkable(word: string) {
  if (word.length < 2 || /\p{N}|\\/u.test(word)) return false;
  return word !== word.toUpperCase() || word === word.toLowerCase();
}

/** Whether `from, to` overlaps a placeholder, or touches one if `near`. */
function nearPlaceholder(
  run: ProseRun,
  from: number,
  to: number,
  near: boolean,
) {
  const margin = near ? 1 : 0;
  const list = run.placeholders;
  for (let i = 0; i < list.length; i += 2)
    if (
      from < (list[i + 1] as number) + margin &&
      to + margin > (list[i] as number)
    )
      return true;
  return false;
}

function mapRunLint(
  source: string,
  run: ProseRun,
  lint: ProseLint,
  grammar: boolean,
): SourceProseDiagnostic | undefined {
  const spelling = spellingKinds.has(lint.kind);
  if (!spelling && !grammar) return undefined;
  // Placeholders stand for math and citations, whose words Harper can't
  // see, so it can't judge them or, except for spelling, what's next to them.
  if (nearPlaceholder(run, lint.from, lint.to, !spelling)) return undefined;
  // A list item, table cell or the text after a footnote may start in
  // lowercase.
  if (run.continued && lint.from === 0 && lint.kind === "Capitalization")
    return undefined;
  const problem = run.text.slice(lint.from, lint.to);
  if (spelling && !checkable(problem)) return undefined;
  const { from, to } = proseRunSource(run, lint.from, lint.to);
  if (to <= from && lint.to > lint.from) return undefined;
  const exact = source.slice(from, to) === problem;
  const message = lint.message.replace(/`([^`]*)`/g, "“$1”");
  return {
    from,
    to,
    problem,
    kind: lint.kind,
    message,
    exact,
    suggestions: exact ? lint.suggestions.slice(0, maxSuggestions) : [],
  };
}

async function checkDocument(
  request: Extract<ProseRequest, { type: "check-document" }>,
  generation: number,
): Promise<Extract<ProseResponse, { diagnostics: SourceProseDiagnostic[] }>> {
  const isStale = () => generations.get(request.docId) !== generation;
  if (isStale()) {
    return { id: request.id, diagnostics: [], hasMore: false };
  }
  const state = documents.get(request.docId);
  if (!state) {
    return {
      id: request.id,
      diagnostics: [],
      hasMore: false,
      needsFullText: true,
    };
  }

  const { text, runs } = state;
  const { language, grammar, viewportFrom, viewportTo, urgentOnly } = request;
  const onScreen: string[] = [];
  const offScreen: string[] = [];
  const seen = new Set<string>();

  for (const run of runs) {
    const key = `${language}\u0000${run.text}`;
    if (runCache.get(key) !== undefined || seen.has(run.text)) continue;
    seen.add(run.text);
    const from = run.map[1] as number;
    const to = run.map.at(-2) as number;
    if (to >= viewportFrom - urgentMargin && from <= viewportTo + urgentMargin)
      onScreen.push(run.text);
    else offScreen.push(run.text);
  }

  const toLint = urgentOnly ? onScreen : [...onScreen, ...offScreen];
  if (toLint.length > 0) {
    const activeLinter = await harper(language);
    for (const runText of toLint) {
      if (isStale()) {
        return { id: request.id, diagnostics: [], hasMore: false };
      }
      const key = `${language}\u0000${runText}`;
      if (runCache.get(key) !== undefined) continue;
      runCache.set(key, await lintText(activeLinter, runText));
    }
  }

  if (isStale()) {
    return { id: request.id, diagnostics: [], hasMore: false };
  }

  const diagnostics: SourceProseDiagnostic[] = [];
  for (const run of runs) {
    const lints = runCache.get(`${language}\u0000${run.text}`);
    if (!lints) continue;
    for (const lint of lints) {
      const mapped = mapRunLint(text, run, lint, grammar);
      if (mapped) diagnostics.push(mapped);
    }
  }

  return {
    id: request.id,
    diagnostics,
    hasMore: urgentOnly && offScreen.length > 0,
  };
}

type QueuedWork =
  | {
      kind: "check";
      request: Extract<ProseRequest, { type: "check-document" }>;
      generation: number;
    }
  | {
      kind: "texts";
      request: Extract<ProseRequest, { texts: string[] }>;
    };

const urgentQueue: QueuedWork[] = [];
const backgroundQueue: QueuedWork[] = [];
let pumping = false;

function cancelQueuedChecks(docId: number) {
  for (const queue of [urgentQueue, backgroundQueue]) {
    for (let i = queue.length - 1; i >= 0; i--) {
      const item = queue[i]!;
      if (item.kind === "check" && item.request.docId === docId) {
        queue.splice(i, 1);
        self.postMessage({
          id: item.request.id,
          diagnostics: [],
          hasMore: false,
        } satisfies ProseResponse);
      }
    }
  }
}

async function pumpQueue() {
  if (pumping) return;
  pumping = true;
  try {
    while (urgentQueue.length > 0 || backgroundQueue.length > 0) {
      const item = urgentQueue.shift() ?? backgroundQueue.shift()!;
      let response: ProseResponse;
      try {
        if (item.kind === "check") {
          response = await checkDocument(item.request, item.generation);
        } else {
          const activeLinter = await harper(item.request.language);
          const lints: ProseLint[][] = [];
          for (const text of item.request.texts)
            lints.push(await lintText(activeLinter, text));
          response = { id: item.request.id, lints };
        }
      } catch (cause) {
        response = {
          id: item.request.id,
          error:
            cause instanceof Error ? cause.message : "Harper failed to load.",
        };
      }
      self.postMessage(response);
    }
  } finally {
    pumping = false;
  }
}

self.onmessage = ({ data }: MessageEvent<ProseRequest>) => {
  if ("type" in data) {
    if (data.type === "cancel-document") {
      bumpGeneration(data.docId);
      cancelQueuedChecks(data.docId);
      self.postMessage({
        id: data.id,
        cancelled: true,
      } satisfies ProseResponse);
      return;
    }
    if (data.type === "close-document") {
      bumpGeneration(data.docId);
      cancelQueuedChecks(data.docId);
      documents.delete(data.docId);
      generations.delete(data.docId);
      self.postMessage({ id: data.id, closed: true } satisfies ProseResponse);
      return;
    }
    // Apply text/delta immediately in arrival order, then supersede older queued checks.
    const hasDoc = syncDocumentState(data);
    const generation = bumpGeneration(data.docId);
    cancelQueuedChecks(data.docId);
    if (!hasDoc) {
      self.postMessage({
        id: data.id,
        diagnostics: [],
        hasMore: false,
        needsFullText: true,
      } satisfies ProseResponse);
      return;
    }
    const target = data.urgentOnly ? urgentQueue : backgroundQueue;
    target.push({ kind: "check", request: data, generation });
    void pumpQueue();
    return;
  }
  urgentQueue.push({ kind: "texts", request: data });
  void pumpQueue();
};
