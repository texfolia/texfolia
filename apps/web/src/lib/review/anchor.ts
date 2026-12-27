export const anchorContextRadius = 80;

export type TextAnchor = {
  quote: string;
  contextBefore: string;
  contextAfter: string;
  fromOffset: number;
  toOffset: number;
  startLine: number;
  endLine: number;
};

export type StoredAnchor = {
  quote?: string | null;
  contextBefore?: string | null;
  contextAfter?: string | null;
  fromOffset?: number | null;
  toOffset?: number | null;
};

/** 1-based line number for a 0-based character offset in `text`. */
function lineNumberAt(text: string, offset: number): number {
  const clamped = Math.max(0, Math.min(offset, text.length));
  let line = 1;
  for (let i = 0; i < clamped; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

/** Builds a full text anchor from a character range `[from, to]` in `text`. */
export function createAnchor(
  text: string,
  from: number,
  to: number,
): TextAnchor {
  const start = Math.max(0, Math.min(from, text.length));
  const end = Math.max(start, Math.min(to, text.length));
  const quote = text.slice(start, end);
  const contextBefore = text.slice(
    Math.max(0, start - anchorContextRadius),
    start,
  );
  const contextAfter = text.slice(
    end,
    Math.min(text.length, end + anchorContextRadius),
  );
  const startLine = lineNumberAt(text, start);
  const endOffset = end > start ? end - 1 : start;
  const endLine = lineNumberAt(text, endOffset);
  return {
    quote,
    contextBefore,
    contextAfter,
    fromOffset: start,
    toOffset: end,
    startLine,
    endLine,
  };
}

function commonSuffixLength(a: string, b: string): number {
  const max = Math.min(a.length, b.length);
  let matched = 0;
  while (
    matched < max &&
    a.charCodeAt(a.length - 1 - matched) ===
      b.charCodeAt(b.length - 1 - matched)
  )
    matched++;
  return matched;
}

function commonPrefixLength(a: string, b: string): number {
  const max = Math.min(a.length, b.length);
  let matched = 0;
  while (matched < max && a.charCodeAt(matched) === b.charCodeAt(matched))
    matched++;
  return matched;
}

function allOccurrences(text: string, needle: string): number[] {
  if (!needle) return [];
  const positions: number[] = [];
  let index = text.indexOf(needle, 0);
  while (index !== -1) {
    positions.push(index);
    index = text.indexOf(needle, index + 1);
  }
  return positions;
}

/**
 * Resolves a quoted passage inside `text` (for AI / MCP tools that specify a
 * quote and optional 1-based `startLine` hint instead of raw offsets).
 */
export function anchorFromQuote(
  text: string,
  quote: string,
  startLineHint?: number,
):
  | { ok: true; anchor: TextAnchor }
  | { ok: false; reason: "not-found" | "ambiguous"; count: number } {
  const positions = allOccurrences(text, quote);
  if (positions.length === 0)
    return { ok: false, reason: "not-found", count: 0 };
  if (positions.length === 1)
    return {
      ok: true,
      anchor: createAnchor(text, positions[0]!, positions[0]! + quote.length),
    };
  if (startLineHint !== undefined) {
    let bestPos = positions[0]!;
    let bestDist = Math.abs(lineNumberAt(text, bestPos) - startLineHint);
    let tied = false;
    for (let i = 1; i < positions.length; i++) {
      const pos = positions[i]!;
      const dist = Math.abs(lineNumberAt(text, pos) - startLineHint);
      if (dist < bestDist) {
        bestPos = pos;
        bestDist = dist;
        tied = false;
      } else if (dist === bestDist) {
        tied = true;
      }
    }
    if (!tied)
      return {
        ok: true,
        anchor: createAnchor(text, bestPos, bestPos + quote.length),
      };
  }
  return { ok: false, reason: "ambiguous", count: positions.length };
}

/**
 * The places in `text` that can be the anchored passage, the likeliest first.
 * The stored offsets win outright if they still hold the quote. Otherwise each
 * occurrence scores how much of the stored context surrounds it.
 */
export function anchorMatches(
  text: string,
  { quote, contextBefore, contextAfter, fromOffset, toOffset }: StoredAnchor,
) {
  if (!quote) return [];
  if (
    fromOffset != null &&
    toOffset != null &&
    fromOffset >= 0 &&
    toOffset <= text.length &&
    text.slice(fromOffset, toOffset) === quote
  )
    return [{ from: fromOffset, to: toOffset, score: Infinity }];

  const distance = (from: number) => Math.abs(from - (fromOffset ?? 0));
  return allOccurrences(text, quote)
    .map((from) => {
      const to = from + quote.length;
      const before = text.slice(Math.max(0, from - anchorContextRadius), from);
      const after = text.slice(to, to + anchorContextRadius);
      const score =
        commonSuffixLength(before, contextBefore ?? "") +
        commonPrefixLength(after, contextAfter ?? "");
      return { from, to, score };
    })
    .sort((a, b) => b.score - a.score || distance(a.from) - distance(b.from));
}

/** Where to show a stored anchor: its likeliest place, if it has one. */
export function resolveAnchor(text: string, anchor: StoredAnchor) {
  return anchorMatches(text, anchor)[0] ?? null;
}

export type AppliedSuggestion =
  | { ok: true; updatedText: string }
  | { ok: false; reason: "missing-quote" | "stale" | "ambiguous" };

/** So little context left around the quote means that it is another passage. */
const minContextScore = 4;

/**
 * Replaces the anchored passage, but only where there is no doubt about which
 * one that is. Text that changed since the suggestion was made stays as it is.
 */
export function applySuggestionReplacement(
  text: string,
  anchor: StoredAnchor,
  suggestedText: string,
): AppliedSuggestion {
  if (!anchor.quote) return { ok: false, reason: "missing-quote" };
  const [best, next] = anchorMatches(text, anchor);
  const context =
    (anchor.contextBefore ?? "").length + (anchor.contextAfter ?? "").length;
  if (!best || best.score < Math.min(minContextScore, context))
    return { ok: false, reason: "stale" };
  if (next?.score === best.score) return { ok: false, reason: "ambiguous" };
  return {
    ok: true,
    updatedText: text.slice(0, best.from) + suggestedText + text.slice(best.to),
  };
}
