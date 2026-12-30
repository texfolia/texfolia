import { expect, test } from "bun:test";

import { createTwoFilesPatch } from "diff";

import { readPatch } from "./diff-lines.ts";

test("reads every file of a patch, with its line numbers", () => {
  const patch = [
    createTwoFilesPatch("a/main.tex", "b/main.tex", "one\ntwo\n", "one\n2\n"),
    "Binary file changed: figure.png\n",
    createTwoFilesPatch("/dev/null", "b/new.tex", "", "-- new\n"),
    createTwoFilesPatch("a/old.tex", "/dev/null", "-- old\n", ""),
  ].join("\n");
  expect(readPatch(patch)).toEqual([
    {
      path: "main.tex",
      added: 1,
      removed: 1,
      lines: [
        { kind: "same", before: 1, after: 1, text: "one" },
        { kind: "removed", before: 2, text: "two" },
        { kind: "added", after: 2, text: "2" },
      ],
    },
    {
      path: "new.tex",
      added: 1,
      removed: 0,
      lines: [{ kind: "added", after: 1, text: "-- new" }],
    },
    {
      path: "old.tex",
      added: 0,
      removed: 1,
      lines: [{ kind: "removed", before: 1, text: "-- old" }],
    },
    { path: "figure.png", added: 0, removed: 0, lines: null },
  ]);
});

test("an empty patch has no files", () => {
  expect(readPatch("")).toEqual([]);
});
