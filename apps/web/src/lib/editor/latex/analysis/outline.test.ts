import { expect, test } from "bun:test";

import { headingsAt, type OutlineEntry } from "./outline.ts";

const heading = (
  path: string,
  line: number,
  title: string,
  children: OutlineEntry[] = [],
): OutlineEntry => ({ path, line, title, level: 1, children });

const outline = [
  heading("main.tex", 5, "Introduction", [heading("main.tex", 9, "Setting")]),
  heading("main.tex", 20, "Results", [heading("proofs.tex", 1, "Proofs")]),
];

test("finds the headings around a line, from the outermost in", () => {
  const titles = (path: string, line: number) =>
    headingsAt(outline, path, line).map(({ title }) => title);
  expect(titles("main.tex", 1)).toEqual([]);
  expect(titles("main.tex", 5)).toEqual(["Introduction"]);
  expect(titles("main.tex", 12)).toEqual(["Introduction", "Setting"]);
  expect(titles("main.tex", 30)).toEqual(["Results"]);
  expect(titles("proofs.tex", 3)).toEqual(["Proofs"]);
});
