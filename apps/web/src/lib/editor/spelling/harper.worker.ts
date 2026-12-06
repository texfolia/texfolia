import {
  ProseDocument,
  type ProseRun,
  proseRuns,
  proseRunSource,
} from "@texfolia/latex-prose";
import { Dialect, LocalLinter, SuggestionKind } from "harper.js";
// The slim binary is Harper on its own; the full one fetches both binaries.
import { slimBinary } from "harper.js/slimBinary";

import type {
  ProseLint,
  ProseRequest,
  ProseResponse,
  ProseSuggestion,
  SourceProseDiagnostic,
} from "./checker";
import type { SpellingDialect } from "./languages";
import { LruCache } from "./lru-cache";

const dialects: Record<SpellingDialect, Dialect> = {
  "en-US": Dialect.American,
  "en-GB": Dialect.British,
  "en-CA": Dialect.Canadian,
};
const suggestionKinds: Record<SuggestionKind, ProseSuggestion["kind"]> = {
  [SuggestionKind.Replace]: "replace",
  [SuggestionKind.Remove]: "remove",
  [SuggestionKind.InsertAfter]: "insert",
};

// Harper's binary loads on the first request and stays for the worker's life.
let linter: LocalLinter | undefined;
let dialect: SpellingDialect | undefined;

async function harper(language: SpellingDialect) {
  if (!linter) {
    linter = new LocalLinter({
      binary: slimBinary,
      dialect: dialects[language],
    });
    dialect = language;
  } else if (dialect !== language) {
    await linter.setDialect(dialects[language]);
    dialect = language;
  }
  return linter;
}

/** UTF-16 offsets of a text's code points, if it has any surrogate pairs. */
function codePointOffsets(text: string) {
  if (!/[\uD800-\uDBFF]/.test(text)) return undefined;
  const offsets: number[] = [];
  for (let i = 0; i < text.length; i++) {
    offsets.push(i);
    const c = text.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) i++;
  }
  offsets.push(text.length);
  return offsets;
}

/** Lints one run of prose, with UTF-16 offsets into it. */
export async function lintText(linter: LocalLinter, text: string) {
  const lints = await linter.lint(text, { language: "plaintext" });
  const result: ProseLint[] = [];
  let offsets: number[] | undefined | null = null;
  for (const lint of lints) {
    const span = lint.span();
    let from = span.start;
    let to = span.end;
    span.free();
    const problem = lint.get_problem_text();
    // Spans should be UTF-16 offsets; if they count code points, convert.
    if (text.slice(from, to) !== problem) {
      if (offsets === null) offsets = codePointOffsets(text);
      if (offsets) {
        from = offsets[from] ?? from;
        to = offsets[to] ?? to;
      }
    }
    const suggestions = lint.suggestions().map((suggestion) => {
      const value: ProseSuggestion = {
        kind: suggestionKinds[suggestion.kind()] ?? "replace",
        text: suggestion.get_replacement_text(),
      };
      suggestion.free();
      return value;
    });
    if (text.slice(from, to) === problem)
      result.push({
        from,
        to,
        kind: lint.lint_kind(),
        message: lint.message(),
        suggestions,
      });
    lint.free();
  }
  return result;
}

const maxSuggestions = 5;
const urgentMargin = 4_000;
const spellingKinds = new Set(["Spelling", "Typo"]);
const runCache = new LruCache<string, ProseLint[]>(20_000);
const documents = new Map<
  number,
  { prose: ProseDocument; text: string; runs: ProseRun[] }
>();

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
): Promise<Extract<ProseResponse, { diagnostics: SourceProseDiagnostic[] }>> {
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
  }
  if (!state) {
    return { id: request.id, diagnostics: [], hasMore: false };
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
      const key = `${language}\u0000${runText}`;
      if (runCache.get(key) !== undefined) continue;
      runCache.set(key, await lintText(activeLinter, runText));
    }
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

self.onmessage = async ({ data }: MessageEvent<ProseRequest>) => {
  let response: ProseResponse;
  try {
    if ("type" in data) {
      if (data.type === "close-document") {
        documents.delete(data.docId);
        response = { id: data.id, closed: true };
      } else {
        response = await checkDocument(data);
      }
    } else {
      const activeLinter = await harper(data.language);
      const lints: ProseLint[][] = [];
      for (const text of data.texts)
        lints.push(await lintText(activeLinter, text));
      response = { id: data.id, lints };
    }
  } catch (cause) {
    response = {
      id: data.id,
      error: cause instanceof Error ? cause.message : "Harper failed to load.",
    };
  }
  self.postMessage(response);
};
