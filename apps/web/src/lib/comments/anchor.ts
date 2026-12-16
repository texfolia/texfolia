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

export type ResolvedAnchor = {
  from: number;
  to: number;
  exact: boolean;
};

export type HighlightableThread = StoredAnchor & {
  id: string;
  kind: "comment" | "suggestion";
  status: "open" | "resolved" | "accepted" | "rejected";
};

export type ResolvedReviewHighlight<T extends HighlightableThread> = {
  thread: T;
  from: number;
  to: number;
  selected: boolean;
};

/**
 * Single source of truth for mapping open review threads onto character ranges
 * in a file's canonical source text (shared by both CodeMirror and TipTap).
 */
export function resolveReviewHighlights<T extends HighlightableThread>(
  text: string,
  threads: readonly T[],
  selectedId: string | null,
): ResolvedReviewHighlight<T>[] {
  const highlights: ResolvedReviewHighlight<T>[] = [];
  for (const thread of threads) {
    if (thread.status !== "open" || !thread.quote) continue;
    const resolved = resolveAnchor(text, thread);
    if (!resolved || resolved.from >= resolved.to) continue;
    highlights.push({
      thread,
      from: resolved.from,
      to: resolved.to,
      selected: thread.id === selectedId,
    });
  }
  highlights.sort((a, b) => a.from - b.from || a.to - b.to);
  return highlights;
}

/** 1-based line number for a 0-based character offset in `text`. */
export function lineNumberAt(text: string, offset: number): number {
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
 * Resolves a stored anchor against the current `text`.
 * Fast-paths when the stored offsets still match `quote`; otherwise searches
 * for `quote` and picks the occurrence with the best surrounding context match.
 */
export function resolveAnchor(
  text: string,
  anchor: StoredAnchor,
): ResolvedAnchor | null {
  const quote = anchor.quote;
  if (quote === null || quote === undefined || quote.length === 0) return null;

  if (
    anchor.fromOffset !== null &&
    anchor.fromOffset !== undefined &&
    anchor.toOffset !== null &&
    anchor.toOffset !== undefined &&
    anchor.fromOffset >= 0 &&
    anchor.toOffset <= text.length &&
    text.slice(anchor.fromOffset, anchor.toOffset) === quote
  ) {
    return { from: anchor.fromOffset, to: anchor.toOffset, exact: true };
  }

  const positions = allOccurrences(text, quote);
  if (positions.length === 0) return null;
  if (positions.length === 1) {
    const pos = positions[0]!;
    return { from: pos, to: pos + quote.length, exact: false };
  }

  const expectedBefore = anchor.contextBefore ?? "";
  const expectedAfter = anchor.contextAfter ?? "";
  const expectedOffset = anchor.fromOffset ?? 0;

  let bestPos = positions[0]!;
  let bestContextScore = -1;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (const pos of positions) {
    const before = text.slice(Math.max(0, pos - anchorContextRadius), pos);
    const after = text.slice(
      pos + quote.length,
      Math.min(text.length, pos + quote.length + anchorContextRadius),
    );
    const score =
      commonSuffixLength(before, expectedBefore) +
      commonPrefixLength(after, expectedAfter);
    const distance = Math.abs(pos - expectedOffset);
    if (
      score > bestContextScore ||
      (score === bestContextScore && distance < bestDistance)
    ) {
      bestPos = pos;
      bestContextScore = score;
      bestDistance = distance;
    }
  }

  return { from: bestPos, to: bestPos + quote.length, exact: false };
}
