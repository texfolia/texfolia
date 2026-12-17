import { describe, expect, test } from "bun:test";

import { createAnchor } from "~/lib/review/anchor";

import { applySuggestionReplacement } from "./apply";

describe("applySuggestionReplacement", () => {
  test("applies replacement when exact offsets still match the quoted passage", () => {
    const source = "\\section{Intro}\nThis method is slow.\n";
    const from = source.indexOf("is slow");
    const anchor = createAnchor(source, from, from + "is slow".length);

    const result = applySuggestionReplacement(source, anchor, "converges fast");

    expect(result).toEqual({
      ok: true,
      from,
      to: from + "is slow".length,
      exact: true,
      updatedText: "\\section{Intro}\nThis method converges fast.\n",
    });
  });

  test("applies replacement when unrelated earlier edits shifted offsets", () => {
    const original = "\\section{Intro}\nThis method is slow.\n";
    const from = original.indexOf("is slow");
    const anchor = createAnchor(original, from, from + "is slow".length);

    const edited = `% added header comment\n${original}`;
    const result = applySuggestionReplacement(edited, anchor, "converges fast");

    expect(result.ok).toBe(true);

    if (result.ok) {
      expect(result.exact).toBe(false);
      expect(result.updatedText).toBe(
        "% added header comment\n\\section{Intro}\nThis method converges fast.\n",
      );
    }
  });

  test("refuses to overwrite when the quoted passage was edited since the suggestion was made", () => {
    const original = "Alpha.\nTarget wording here.\nOmega.\n";
    const from = original.indexOf("Target wording here.");
    const anchor = createAnchor(
      original,
      from,
      from + "Target wording here.".length,
    );

    const edited = "Alpha.\nAlready revised wording.\nOmega.\n";

    expect(
      applySuggestionReplacement(edited, anchor, "Suggested wording."),
    ).toEqual({
      ok: false,
      reason: "stale",
    });
  });

  test("refuses to overwrite an unrelated identical passage when the original passage changed", () => {
    const original =
      "Section A: alpha beta.\n\nSection B: completely unrelated alpha.\n";
    const from = original.indexOf("alpha");
    const anchor = createAnchor(original, from, from + "alpha".length);

    // Original passage in Section A was rewritten; only the unrelated copy in Section B remains.
    const edited =
      "Section A: gamma delta.\n\nSection B: completely unrelated alpha.\n";

    expect(applySuggestionReplacement(edited, anchor, "omega")).toEqual({
      ok: false,
      reason: "stale",
    });
  });

  test("refuses ambiguous shifted matches when two occurrences have identical context", () => {
    const original = "repeat item\nrepeat item\n";
    const anchor = {
      quote: "item",
      contextBefore: null,
      contextAfter: null,
      fromOffset: null,
      toOffset: null,
    };

    expect(applySuggestionReplacement(original, anchor, "entry")).toEqual({
      ok: false,
      reason: "ambiguous",
    });
  });
});
