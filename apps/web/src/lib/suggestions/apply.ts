import {
  allOccurrences,
  anchorContextRadius,
  commonPrefixLength,
  commonSuffixLength,
  type StoredAnchor,
} from "#lib/review/anchor.ts";

export type ApplySuggestionResult =
  | {
      ok: true;
      from: number;
      to: number;
      exact: boolean;
      updatedText: string;
    }
  | {
      ok: false;
      reason: "missing-quote" | "stale" | "ambiguous";
    };

/**
 * Applies a proposed replacement to `currentText` only if the original passage
 * is still intact. Refuses to overwrite a passage that changed since the
 * suggestion was created, even if the same text appears elsewhere in a
 * different context.
 */
export function applySuggestionReplacement(
  currentText: string,
  anchor: StoredAnchor,
  suggestedText: string,
): ApplySuggestionResult {
  const quote = anchor.quote;
  if (quote === null || quote === undefined || quote.length === 0) {
    return { ok: false, reason: "missing-quote" };
  }

  if (
    anchor.fromOffset !== null &&
    anchor.fromOffset !== undefined &&
    anchor.toOffset !== null &&
    anchor.toOffset !== undefined &&
    anchor.fromOffset >= 0 &&
    anchor.toOffset <= currentText.length &&
    currentText.slice(anchor.fromOffset, anchor.toOffset) === quote
  ) {
    return {
      ok: true,
      from: anchor.fromOffset,
      to: anchor.toOffset,
      exact: true,
      updatedText:
        currentText.slice(0, anchor.fromOffset) +
        suggestedText +
        currentText.slice(anchor.toOffset),
    };
  }

  const positions = allOccurrences(currentText, quote);
  if (positions.length === 0) {
    return { ok: false, reason: "stale" };
  }

  const expectedBefore = anchor.contextBefore ?? "";
  const expectedAfter = anchor.contextAfter ?? "";
  const hasExpectedContext =
    expectedBefore.length > 0 || expectedAfter.length > 0;

  if (!hasExpectedContext) {
    if (positions.length > 1) return { ok: false, reason: "ambiguous" };
    const from = positions[0]!;
    const to = from + quote.length;
    return {
      ok: true,
      from,
      to,
      exact: false,
      updatedText:
        currentText.slice(0, from) + suggestedText + currentText.slice(to),
    };
  }

  let bestPos = -1;
  let bestScore = -1;
  let tied = false;

  for (const pos of positions) {
    const before = currentText.slice(
      Math.max(0, pos - anchorContextRadius),
      pos,
    );
    const after = currentText.slice(
      pos + quote.length,
      Math.min(currentText.length, pos + quote.length + anchorContextRadius),
    );
    const score =
      commonSuffixLength(before, expectedBefore) +
      commonPrefixLength(after, expectedAfter);
    if (score > bestScore) {
      bestPos = pos;
      bestScore = score;
      tied = false;
    } else if (score === bestScore) {
      tied = true;
    }
  }

  const minContextScore = Math.min(
    4,
    expectedBefore.length + expectedAfter.length,
  );
  if (bestScore < minContextScore || bestPos < 0) {
    return { ok: false, reason: "stale" };
  }
  if (tied) {
    return { ok: false, reason: "ambiguous" };
  }

  const to = bestPos + quote.length;
  return {
    ok: true,
    from: bestPos,
    to,
    exact: false,
    updatedText:
      currentText.slice(0, bestPos) + suggestedText + currentText.slice(to),
  };
}
