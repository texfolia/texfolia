import { Dialect, LocalLinter, SuggestionKind } from "harper.js";
// The slim binary is Harper on its own; the full one fetches both binaries.
import { slimBinary } from "harper.js/slimBinary";

import type {
  ProseLint,
  ProseRequest,
  ProseResponse,
  ProseSuggestion,
} from "./checker";
import type { SpellingDialect } from "./languages";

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

self.onmessage = async ({ data }: MessageEvent<ProseRequest>) => {
  let response: ProseResponse;
  try {
    const linter = await harper(data.language);
    const lints: ProseLint[][] = [];
    for (const text of data.texts) lints.push(await lintText(linter, text));
    response = { id: data.id, lints };
  } catch (cause) {
    response = {
      id: data.id,
      error: cause instanceof Error ? cause.message : "Harper failed to load.",
    };
  }
  self.postMessage(response);
};
