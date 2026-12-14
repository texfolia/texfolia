import { expect, test } from "bun:test";

import type { Action } from "@codemirror/lint";
import { EditorState, type TransactionSpec } from "@codemirror/state";
import { latex } from "@texfolia/codemirror-lang-latex";
import { createLintDocument } from "@texfolia/lint";

import {
  analyzeProject,
  scanFile,
} from "#/features/editor/latex/analysis/analysis";

import {
  editorLintDiagnostics,
  projectDiagnostics,
  sameOffsetProblems,
} from "./language";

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

function analyze(files: Record<string, string>) {
  const scanned = new Map(
    Object.entries(files).map(([path, text]) => [path, scanFile(path, text)]),
  );
  return analyzeProject(scanned, Object.keys(files), {});
}

test("undefined citations offer their suggestions and Add reference", () => {
  const doc = "See \\cite{knuht1984}.";
  const { problems } = analyze({
    "main.tex": doc,
    "refs.bib": "@book{knuth1984,\n}\n",
  });
  const inMain = problems.filter((problem) => problem.path === "main.tex");
  const added: string[] = [];
  let current = state(doc);
  const [diagnostic] = projectDiagnostics(current, inMain, (key) =>
    added.push(key),
  );

  expect(diagnostic).toMatchObject({
    from: 10,
    to: 19,
    source: "unknown-citation",
  });
  expect(diagnostic?.actions?.map(({ name }) => name)).toEqual([
    "Use “knuth1984”",
    "Add reference…",
  ]);

  const view = {
    get state() {
      return current;
    },
    dispatch(spec: TransactionSpec) {
      current = current.update(spec).state;
    },
  } as unknown as Parameters<Action["apply"]>[0];
  const { from, to } = diagnostic!;
  diagnostic!.actions![0]!.apply(view, from, to);

  expect(current.doc.toString()).toBe("See \\cite{knuth1984}.");

  // The key changed since the analysis, so the suggestion doesn't apply.
  diagnostic!.actions![0]!.apply(view, from, to);

  expect(current.doc.toString()).toBe("See \\cite{knuth1984}.");

  diagnostic!.actions![1]!.apply(view, from, to);

  expect(added).toEqual(["knuht1984"]);

  expect(
    projectDiagnostics(state(doc, true), inMain)[0]?.actions,
  ).toBeUndefined();
});

test("project problems the document has no room for wait for the next analysis", () => {
  const { problems } = analyze({ "main.tex": "\\ref{a}\n\\ref{b}" });

  expect(problems.map(({ line }) => line)).toEqual([1, 2]);
  expect(
    projectDiagnostics(state("\\ref{a}"), problems).map(({ from, to }) => [
      from,
      to,
    ]),
  ).toEqual([[5, 6]]);
  expect(projectDiagnostics(state("\\r"), problems)).toEqual([]);
});

test("lint results compare equal only while every problem stays put", () => {
  const session = createLintDocument("Wait... and so.");
  try {
    const before = session.diagnostics();
    session.replace(15, 15, " More");
    const typedAfter = session.diagnostics();
    session.replace(0, 0, "x");
    const typedBefore = session.diagnostics();

    expect(before.length).toBeGreaterThan(0);
    expect(sameOffsetProblems(before, typedAfter)).toBe(true);
    expect(sameOffsetProblems(typedAfter, typedBefore)).toBe(false);
  } finally {
    session.dispose();
  }
});

test("a problem's fix applies where the problem is now, after edits before it", () => {
  let current = state("Wait... done");
  const [ellipsis] = editorLintDiagnostics(current, undefined);
  const view = {
    get state() {
      return current;
    },
    dispatch(spec: TransactionSpec) {
      current = current.update(spec).state;
    },
  } as unknown as Parameters<Action["apply"]>[0];
  // The editor moves the problem's mark with this edit, without linting again.
  const edit = current.update({ changes: { from: 0, insert: "Now. " } });
  current = edit.state;
  const from = edit.changes.mapPos(ellipsis!.from);
  const to = edit.changes.mapPos(ellipsis!.to);
  ellipsis!.actions![0]!.apply(view, from, to);

  expect(current.doc.toString()).toBe("Now. Wait\\dots{} done");
});
