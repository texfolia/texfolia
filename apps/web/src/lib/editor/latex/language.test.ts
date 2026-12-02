import { expect, test } from "bun:test";

import { EditorState } from "@codemirror/state";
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
