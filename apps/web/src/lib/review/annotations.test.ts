import { describe, expect, test } from "bun:test";

import { createAnchor } from "./anchor";
import { resolveReviewAnnotations } from "./annotations";

describe("resolveReviewAnnotations", () => {
  test("projects only open anchored comments and suggestions sorted by offset", () => {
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
    const annotations = resolveReviewAnnotations(
      doc,
      [
        {
          id: "t-third",
          kind: "suggestion",
          status: "open",
          suggestedText: "Final",
          ...thirdAnchor,
        },
        {
          id: "t-resolved",
          kind: "comment",
          status: "resolved",
          suggestedText: null,
          ...firstAnchor,
        },
        {
          id: "t-first",
          kind: "comment",
          status: "open",
          suggestedText: null,
          ...firstAnchor,
        },
      ],
      "t-third",
    );

    expect(annotations).toEqual([
      {
        id: "t-first",
        kind: "comment",
        from: 0,
        to: 5,
        selected: false,
      },
      {
        id: "t-third",
        kind: "suggestion",
        from: doc.indexOf("Third"),
        to: doc.indexOf("Third") + 5,
        selected: true,
        replacement: "Final",
      },
    ]);
  });

  test("omits annotations whose anchored passage no longer exists without modifying text", () => {
    const original = "Original sentence.\n";
    const anchor = createAnchor(original, 0, 8);
    const modified = "Rewritten sentence.\n";

    const annotations = resolveReviewAnnotations(
      modified,
      [
        {
          id: "c-1",
          kind: "comment",
          status: "open",
          ...anchor,
        },
      ],
      null,
    );

    expect(annotations).toEqual([]);
    expect(modified).toBe("Rewritten sentence.\n");
  });
});
