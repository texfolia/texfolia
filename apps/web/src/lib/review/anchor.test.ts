import { describe, expect, test } from "bun:test";

import {
  applySuggestionReplacement,
  createAnchor,
  resolveAnchor,
  type StoredAnchor,
} from "./anchor.ts";

const text = "We show one claim. Then we show a claim again.\n";

/** The anchor of the nth place that has `quote`. */
function anchorOf(source: string, quote: string, nth = 0) {
  let from = source.indexOf(quote);
  for (let i = 0; i < nth; i++) from = source.indexOf(quote, from + 1);
  return createAnchor(source, from, from + quote.length);
}

const resolved = (source: string, anchor: StoredAnchor) => {
  const range = resolveAnchor(source, anchor);
  return range && { from: range.from, to: range.to };
};
const applied = (source: string, anchor: StoredAnchor) => {
  const result = applySuggestionReplacement(source, anchor, "result");
  return result.ok ? result.updatedText : result.reason;
};

describe("a quoted passage", () => {
  test("is where it was while the text there is the same", () => {
    const anchor = anchorOf(text, "claim", 1);
    expect(resolved(text, anchor)).toEqual({
      from: anchor.fromOffset,
      to: anchor.toOffset,
    });
    expect(applied(text, anchor)).toBe(
      "We show one claim. Then we show a result again.\n",
    );
  });

  test("is found by the text around it once it moves", () => {
    const anchor = anchorOf(text, "claim", 1);
    const moved = `A new claim comes first. ${text}`;
    expect(resolved(moved, anchor)).toEqual({
      from: anchor.fromOffset + 25,
      to: anchor.toOffset + 25,
    });
    expect(applied(moved, anchor)).toBe(
      "A new claim comes first. We show one claim. Then we show a result again.\n",
    );
  });

  test("is gone once nobody can find it", () => {
    const anchor = anchorOf(text, "claim");
    expect(resolved("Nothing here.", anchor)).toBeNull();
    expect(applied("Nothing here.", anchor)).toBe("stale");
    expect(resolved(text, { quote: "" })).toBeNull();
    expect(applied(text, { quote: null })).toBe("missing-quote");
  });
});

describe("where several passages match as well", () => {
  const repeated = "same same same";

  test("a comment shows at the nearest one", () => {
    const anchor = { quote: "same", fromOffset: 9, toOffset: 14 };
    expect(resolved(repeated, anchor)?.from).toBe(10);
    expect(resolved(repeated, { quote: "same" })?.from).toBe(0);
  });

  test("a suggestion is not applied to any", () => {
    expect(applied(repeated, { quote: "same" })).toBe("ambiguous");
    expect(
      applied("[same] [same]", {
        quote: "same",
        contextBefore: "[",
        contextAfter: "]",
      }),
    ).toBe("ambiguous");
  });
});

test("a suggestion does not follow its words into another context", () => {
  const anchor = anchorOf(text, "claim");
  const rewritten = "Nobody can claim, however, that";
  expect(resolved(rewritten, anchor)?.from).toBe(11);
  expect(applied(rewritten, anchor)).toBe("stale");
  // Without any context on record, the only match is good enough.
  expect(applied(rewritten, { quote: "claim" })).toBe(
    "Nobody can result, however, that",
  );
});
