import { expect, test } from "bun:test";

import type { FormatChange } from "./format";
import { formatChanges } from "./format-changes";

function applyChanges(source: string, changes: readonly FormatChange[]) {
  let out = "";
  let cursor = 0;
  for (const change of changes) {
    expect(change.from).toBeGreaterThanOrEqual(cursor);
    expect(change.to).toBeGreaterThanOrEqual(change.from);

    out += source.slice(cursor, change.from) + change.insert;
    cursor = change.to;
  }
  return out + source.slice(cursor);
}

test("returns no changes when source is already formatted", () => {
  expect(formatChanges("\\section{Hi}\n", "\\section{Hi}\n")).toEqual([]);
});

test("produces minimal whitespace-only edits when reindenting a block", () => {
  const source = "\\begin{itemize}\n\\item one\n\\item two\n\\end{itemize}\n";
  const formatted =
    "\\begin{itemize}\n  \\item one\n  \\item two\n\\end{itemize}\n";
  const changes = formatChanges(source, formatted);

  expect(applyChanges(source, changes)).toBe(formatted);
  // Only the two indentation insertions should be emitted, not the item text.
  expect(changes).toEqual([
    { from: 16, to: 16, insert: "  " },
    { from: 26, to: 26, insert: "  " },
  ]);
});

test("handles large documents with many formatting changes quickly without timing out", () => {
  const block =
    "\\begin{itemize}\n\\item First item with some prose.\n\\item Second item with $x + y = z$.\n\\end{itemize}\n\n";
  const formattedBlock =
    "\\begin{itemize}\n  \\item First item with some prose.\n  \\item Second item with $x + y = z$.\n\\end{itemize}\n\n";
  // ~200 KB document with 4,000 reindented lines
  const source = block.repeat(2_000);
  const formatted = formattedBlock.repeat(2_000);
  const start = performance.now();
  const changes = formatChanges(source, formatted);
  const elapsed = performance.now() - start;

  expect(applyChanges(source, changes)).toBe(formatted);
  expect(elapsed).toBeLessThan(500);
});
