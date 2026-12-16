import { describe, expect, test } from "bun:test";

import {
  anchorFromQuote,
  createAnchor,
  lineNumberAt,
  resolveAnchor,
  resolveReviewHighlights,
} from "./anchor";

describe("comments anchor", () => {
  test("lineNumberAt computes 1-based line numbers", () => {
    const doc = "first\nsecond\nthird";

    expect(lineNumberAt(doc, 0)).toBe(1);
    expect(lineNumberAt(doc, 5)).toBe(1);
    expect(lineNumberAt(doc, 6)).toBe(2);
    expect(lineNumberAt(doc, 13)).toBe(3);
  });

  test("createAnchor captures quote, context, offsets, and lines", () => {
    const doc = "\\section{Intro}\nHello world.\nNext line.";
    const from = doc.indexOf("Hello world.");
    const to = from + "Hello world.".length;
    const anchor = createAnchor(doc, from, to);

    expect(anchor.quote).toBe("Hello world.");
    expect(anchor.contextBefore).toBe("\\section{Intro}\n");
    expect(anchor.contextAfter).toBe("\nNext line.");
    expect(anchor.fromOffset).toBe(from);
    expect(anchor.toOffset).toBe(to);
    expect(anchor.startLine).toBe(2);
    expect(anchor.endLine).toBe(2);
  });

  test("anchorFromQuote resolves unique match and disambiguates by startLine", () => {
    const doc = "alpha\nfoo bar\nbeta\nfoo bar\ngamma";
    const unique = anchorFromQuote(doc, "beta");

    expect(unique.ok).toBe(true);

    if (unique.ok) expect(unique.anchor.startLine).toBe(3);

    const missing = anchorFromQuote(doc, "missing");

    expect(missing).toEqual({ ok: false, reason: "not-found", count: 0 });

    const ambiguous = anchorFromQuote(doc, "foo bar");

    expect(ambiguous).toEqual({ ok: false, reason: "ambiguous", count: 2 });

    const hinted = anchorFromQuote(doc, "foo bar", 4);

    expect(hinted.ok).toBe(true);

    if (hinted.ok) {
      expect(hinted.anchor.startLine).toBe(4);
      expect(doc.slice(hinted.anchor.fromOffset, hinted.anchor.toOffset)).toBe(
        "foo bar",
      );
    }
  });

  test("resolveAnchor handles exact offsets, shifted text, duplicates, and missing text", () => {
    const original =
      "Intro\nTarget phrase here.\nOutro\nTarget phrase here.\nEnd";
    const secondIndex = original.lastIndexOf("Target phrase here.");
    const anchor = createAnchor(
      original,
      secondIndex,
      secondIndex + "Target phrase here.".length,
    );

    expect(resolveAnchor(original, anchor)).toEqual({
      from: secondIndex,
      to: secondIndex + "Target phrase here.".length,
      exact: true,
    });

    const prepended = `New header\n${original}`;
    const resolved = resolveAnchor(prepended, anchor);

    expect(resolved).toEqual({
      from: secondIndex + "New header\n".length,
      to: secondIndex + "New header\n".length + "Target phrase here.".length,
      exact: false,
    });

    expect(resolveAnchor("Completely different content", anchor)).toBeNull();
  });

  test("resolveReviewHighlights resolves only open anchored threads sorted by offset", () => {
    const doc = "First paragraph.\nSecond paragraph.\nThird paragraph.";
    const thirdAnchor = createAnchor(
      doc,
      doc.indexOf("Third"),
      doc.indexOf("Third") + 5,
    );
    const firstAnchor = createAnchor(
      doc,
      doc.indexOf("First"),
      doc.indexOf("First") + 5,
    );
    const highlights = resolveReviewHighlights(
      doc,
      [
        {
          id: "t-third",
          kind: "suggestion",
          status: "open",
          ...thirdAnchor,
        },
        {
          id: "t-resolved",
          kind: "comment",
          status: "resolved",
          ...firstAnchor,
        },
        {
          id: "t-first",
          kind: "comment",
          status: "open",
          ...firstAnchor,
        },
      ],
      "t-third",
    );

    expect(
      highlights.map((h) => ({
        id: h.thread.id,
        from: h.from,
        selected: h.selected,
      })),
    ).toEqual([
      { id: "t-first", from: 0, selected: false },
      { id: "t-third", from: doc.indexOf("Third"), selected: true },
    ]);
  });
});
