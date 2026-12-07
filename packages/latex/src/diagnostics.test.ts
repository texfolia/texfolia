import { expect, test } from "bun:test";

import * as v from "valibot";

import {
  applyFixes,
  type Diagnostic,
  diagnosticSchema,
  fixEdits,
  formatDiagnostic,
  LineIndex,
  offsetsOf,
  rangeOf,
  toLspDiagnostic,
} from "./diagnostics.js";

test("LineIndex maps offsets and positions across LF, CRLF and CR breaks", () => {
  const text = "ab\ncd\r\nef\rg";
  const index = new LineIndex(text);

  expect(index.lines).toBe(4);
  expect(index.position(0)).toEqual({ line: 1, column: 1 });
  expect(index.position(3)).toEqual({ line: 2, column: 1 });
  expect(index.position(7)).toEqual({ line: 3, column: 1 });
  expect(index.position(10)).toEqual({ line: 4, column: 1 });
  expect(index.position(99)).toEqual({ line: 4, column: 2 });
  expect(index.lineEnd(2)).toBe(5);
  expect(index.offset({ line: 2, column: 9 })).toBe(5);

  for (let offset = 0; offset <= text.length; offset++) {
    if (text[offset - 1] === "\r" && text[offset] === "\n") continue;

    expect(index.offset(index.position(offset))).toBe(offset);
  }

  expect(new LineIndex("").lines).toBe(1);
});

test("rangeOf and offsetsOf round-trip, and whole-line ranges cover the lines' text", () => {
  const text = "one\ntwo\nthree\n";
  const index = new LineIndex(text);

  expect(offsetsOf(index, rangeOf(index, 5, 10))).toEqual({ from: 5, to: 10 });
  expect(offsetsOf(index, { line: 2 })).toEqual({ from: 4, to: 7 });
  expect(offsetsOf(index, { line: 2, endLine: 3 })).toEqual({
    from: 4,
    to: 13,
  });
});

const diagnostic: Diagnostic = {
  source: "lint",
  code: "unmatched-brace",
  severity: "warning",
  message: "Unclosed brace “{”",
  path: "chapters/intro.tex",
  line: 3,
  column: 5,
  endLine: 3,
  endColumn: 6,
};

test("diagnostics validate against the schema", () => {
  expect(v.is(diagnosticSchema, diagnostic)).toBe(true);
  expect(v.is(diagnosticSchema, { ...diagnostic, line: 0 })).toBe(false);
});

test("formatDiagnostic writes one command-line line", () => {
  expect(formatDiagnostic(diagnostic)).toBe(
    "chapters/intro.tex:3:5: warning[unmatched-brace]: Unclosed brace “{”",
  );
  expect(
    formatDiagnostic({ ...diagnostic, path: undefined, column: undefined }),
  ).toBe("<input>:3: warning[unmatched-brace]: Unclosed brace “{”");
});

test("toLspDiagnostic uses 0-based positions", () => {
  expect(toLspDiagnostic(diagnostic)).toEqual({
    range: { start: { line: 2, character: 4 }, end: { line: 2, character: 5 } },
    severity: 2,
    code: "unmatched-brace",
    source: "texfolia lint",
    message: "Unclosed brace “{”",
  });

  const wholeLine = { ...diagnostic, column: undefined, endColumn: undefined };

  expect(
    toLspDiagnostic(wholeLine, new LineIndex("a\nb\nline 3\n")).range,
  ).toEqual({
    start: { line: 2, character: 0 },
    end: { line: 2, character: 6 },
  });
  expect(toLspDiagnostic(wholeLine).range.end).toEqual({
    line: 3,
    character: 0,
  });
});

test("applyFixes applies safe fixes, skips overlaps, and applies unsafe ones on request", () => {
  const text = "a...\nb";
  const fix = (
    line: number,
    column: number,
    endColumn: number,
    replacement: string,
    safe?: boolean,
  ): Diagnostic => ({
    source: "lint",
    code: "test",
    severity: "warning",
    message: "Test",
    line,
    column,
    endColumn,
    fixes: [
      {
        title: "Fix",
        edits: [{ line, column, endLine: line, endColumn, text: replacement }],
        ...(safe === undefined ? {} : { safe }),
      },
    ],
  });
  const diagnostics = [
    fix(1, 2, 5, "\\dots", true),
    fix(1, 3, 4, "!", true),
    fix(2, 1, 2, "B"),
  ];

  expect(applyFixes(text, diagnostics)).toEqual({
    output: "a\\dots\nb",
    applied: 1,
  });
  expect(applyFixes(text, diagnostics, { unsafe: true })).toEqual({
    output: "a\\dots\nB",
    applied: 2,
  });
});

test("fixEdits returns the chosen edits by offset, in order", () => {
  const edit = (column: number, text: string): Diagnostic => ({
    source: "lint",
    code: "test",
    severity: "warning",
    message: "Test",
    line: 1,
    column,
    fixes: [
      {
        title: "Fix",
        edits: [{ line: 1, column, endLine: 1, endColumn: column + 1, text }],
        safe: true,
      },
    ],
  });

  expect(fixEdits("abc", [edit(3, "C"), edit(1, "A")])).toEqual({
    edits: [
      { from: 0, to: 1, text: "A" },
      { from: 2, to: 3, text: "C" },
    ],
    applied: 2,
  });
});
