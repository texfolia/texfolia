import { describe, expect, test } from "bun:test";

import { changedLines, planEdits, undoEdits } from "./doc";

/** Applies edits to text, and expects each to match one place. */
function apply(text: string, edits: Parameters<typeof planEdits>[1]) {
  const plan = planEdits(text, edits);
  if (!plan.ok) throw new Error(plan.error);
  return plan.text;
}

describe("taking edits back", () => {
  test.each([
    ["a word", "one two three", [{ oldText: "two", newText: "2" }]],
    ["a deletion", "one two three", [{ oldText: " two", newText: "" }]],
    ["everything", "one", [{ oldText: "one", newText: "" }]],
    [
      "text that repeats",
      "same\n".repeat(50) + "other\n" + "same\n".repeat(50),
      [{ oldText: "other", newText: "same" }],
    ],
    [
      "edits next to each other",
      "a b c d",
      [
        { oldText: "a", newText: "aa" },
        { oldText: "b", newText: "" },
        { oldText: "d", newText: "a" },
      ],
    ],
    [
      "characters of two units",
      "😀".repeat(20) + "x" + "😀".repeat(20),
      [{ oldText: "x", newText: "y" }],
    ],
  ])("restores %s", (_name, text, edits) => {
    const plan = planEdits(text, edits);
    if (!plan.ok) throw new Error(plan.error);
    const undo = undoEdits(text, plan.changes);
    expect(apply(plan.text, undo)).toBe(text);
    for (const { oldText, newText } of undo) {
      expect(oldText.isWellFormed()).toBe(true);
      expect(newText.isWellFormed()).toBe(true);
    }
  });

  test("a replaced file is taken back line by line", () => {
    const line = (index: number) => `Line ${index} of a long enough file\n`;
    const text = Array.from({ length: 40 }, (_, index) => line(index)).join("");
    const next = text.replace(line(3), "Three\n").replace(line(30), "");
    const changes = changedLines(text, next);
    expect(changes).toHaveLength(2);
    const undo = undoEdits(text, changes);
    const later = next.replace(line(20), "Someone's line\n");
    expect(apply(later, undo)).toBe(text.replace(line(20), "Someone's line\n"));
  });
});
