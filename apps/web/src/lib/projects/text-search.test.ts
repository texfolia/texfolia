import { expect, test } from "bun:test";

import { matchingLines, searchPattern } from "./text-search.ts";

function find(
  text: string,
  query: string,
  options: { regex?: boolean; caseSensitive?: boolean } = {},
) {
  const { pattern, error } = searchPattern(query, {
    regex: false,
    caseSensitive: false,
    ...options,
  });
  return error ?? matchingLines(text, pattern!);
}

test("finds every match in a line and leaves out its indentation", () => {
  expect(find("none\n  One and one.  ", "one")).toEqual([
    { line: 1, parts: ["n", "one", ""] },
    { line: 2, parts: ["", "One", " and ", "one", "."] },
  ]);
  expect(find("One one", "one", { caseSensitive: true })).toEqual([
    { line: 1, parts: ["One ", "one", ""] },
  ]);
});

test("reads a query as text unless it is a regular expression", () => {
  expect(find("a.b\naxb", "a.b")).toEqual([
    { line: 1, parts: ["", "a.b", ""] },
  ]);
  expect(find("a.b\naxb", "a.b", { regex: true })).toHaveLength(2);
  expect(find("text", "(", { regex: true })).toBeString();
  // It matches nothing at every position.
  expect(find("word", "x*", { regex: true })).toEqual([]);
});

test("starts a long line shortly before its match", () => {
  expect(find(`${"word ".repeat(50)}here`, "here")).toEqual([
    { line: 1, parts: ["…ord word word word word ", "here", ""] },
  ]);
});
