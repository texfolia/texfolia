import { expect, test } from "bun:test";

import type { Action } from "@codemirror/lint";
import { EditorState, type TransactionSpec } from "@codemirror/state";
import { latex } from "@texfolia/codemirror-lang-latex";

import { editorLintDiagnostics } from "./language";

const state = (doc: string, readOnly = false) =>
  EditorState.create({
    doc,
    extensions: [latex(), EditorState.readOnly.of(readOnly)],
  });

test("lint problems show with their fixes, levels from texfolia.toml, or Fix with AI", () => {
  const diagnostics = editorLintDiagnostics(
    state('Wait... "quoted" \\begin{x}'),
    { "unmatched-environment": "warning" },
    () => {},
  );
  expect(
    diagnostics.map(({ source, severity, actions }) => [
      source,
      severity,
      actions?.map((action) => action.name),
    ]),
  ).toEqual([
    ["ellipsis", "warning", ["Use \\dots"]],
    ["straight-double-quotes", "warning", ["Use `` and '' (unsafe)"]],
    ["unmatched-environment", "warning", ["Fix with AI"]],
  ]);
});

test("rules turned off aren't shown, and read-only documents get no actions", () => {
  const diagnostics = editorLintDiagnostics(state("Wait... and so...", true), {
    ellipsis: "off",
  });
  expect(diagnostics).toEqual([]);
  const [readOnly] = editorLintDiagnostics(state("Wait...", true), undefined);
  expect(readOnly?.actions).toEqual([]);
});

test("Fix all applies every safe fix in the document as one change", () => {
  let current = state('Wait... see figure \\ref{a}, {\\bf b} and "c".');
  const diagnostics = editorLintDiagnostics(current, undefined);
  const [first] = diagnostics;
  expect(first?.actions?.map((action) => action.name)).toEqual([
    "Use \\dots",
    "Fix all (3)",
  ]);
  const view = {
    get state() {
      return current;
    },
    dispatch(spec: TransactionSpec) {
      current = current.update(spec).state;
    },
  } as unknown as Parameters<Action["apply"]>[0];
  first!.actions![1]!.apply(view, first!.from, first!.to);
  expect(current.doc.toString()).toBe(
    'Wait\\dots{} see figure~\\ref{a}, \\textbf{b} and "c".',
  );
});
