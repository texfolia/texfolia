import assert from "node:assert/strict";
import { test } from "node:test";

import { history, undo } from "@codemirror/commands";
import {
  EditorSelection,
  EditorState,
  type StateCommand,
} from "@codemirror/state";

import {
  captionProblem,
  figureSnippet,
  graphicsPath,
  insertLatexSnippet,
  labelFromCaption,
  latexCaption,
  tableSnippet,
  uniqueLabel,
  validFloatPlacement,
  validLabel,
  validLength,
} from "../src/floats";

function editor(doc: string, selection = EditorSelection.single(0)) {
  let state = EditorState.create({ doc, selection, extensions: [history()] });
  return {
    get state() {
      return state;
    },
    run(command: StateCommand) {
      return command({
        state,
        dispatch: (transaction) => {
          state = transaction.state;
        },
      });
    },
  };
}

/** The document with `|` at the cursor. */
function withCursor(state: EditorState) {
  const head = state.selection.main.head;
  return `${state.sliceDoc(0, head)}|${state.sliceDoc(head)}`;
}

function atCursor({ text, cursor }: { text: string; cursor: number }) {
  return `${text.slice(0, cursor)}|${text.slice(cursor)}`;
}

test("figure snippet uses the defaults and ends after the environment", () => {
  const snippet = figureSnippet({
    path: "images/plot.png",
    caption: "Growth by region",
    label: "fig:growth-by-region",
  });
  assert.equal(
    atCursor(snippet),
    [
      "\\begin{figure}[htbp]",
      "  \\centering",
      "  \\includegraphics[width=0.8\\linewidth]{images/plot.png}",
      "  \\caption{Growth by region}",
      "  \\label{fig:growth-by-region}",
      "\\end{figure}|",
    ].join("\n"),
  );
  assert.deepEqual(snippet.packages, ["graphicx"]);
});

test("figure snippet without a path leaves the cursor in its braces", () => {
  const snippet = figureSnippet({ width: "", centering: false, placement: "" });
  assert.equal(
    atCursor(snippet),
    "\\begin{figure}\n  \\includegraphics{|}\n\\end{figure}",
  );
});

test("starred figures and H placement change the environment and packages", () => {
  assert.match(figureSnippet({ starred: true }).text, /^\\begin\{figure\*\}/);
  assert.match(figureSnippet({ starred: true }).text, /\\end\{figure\*\}$/);
  const exact = figureSnippet({ placement: "H", width: "6cm" });
  assert.match(exact.text, /^\\begin\{figure\}\[H\]/);
  assert.match(exact.text, /\\includegraphics\[width=6cm\]/);
  assert.deepEqual(exact.packages, ["graphicx", "float"]);
});

test("table snippet puts the caption above and the cursor in the first cell", () => {
  const snippet = tableSnippet({
    rows: 3,
    columns: 3,
    caption: "Results",
    label: "tab:results",
  });
  assert.equal(
    atCursor(snippet),
    [
      "\\begin{table}[htbp]",
      "  \\centering",
      "  \\caption{Results}",
      "  \\label{tab:results}",
      "  \\begin{tabular}{lll}",
      "    \\toprule",
      "    | & & \\\\",
      "    \\midrule",
      "     & & \\\\",
      "     & & \\\\",
      "    \\bottomrule",
      "  \\end{tabular}",
      "\\end{table}",
    ].join("\n"),
  );
  assert.deepEqual(snippet.packages, ["booktabs"]);
});

test("table snippet supports hline rules, alignment and no header", () => {
  const snippet = tableSnippet({
    rows: 2,
    columns: 2,
    header: false,
    align: "c",
    rules: "hline",
    placement: "H",
    starred: false,
  });
  assert.equal(
    snippet.text,
    [
      "\\begin{table}[H]",
      "  \\centering",
      "  \\begin{tabular}{cc}",
      "    \\hline",
      "     & \\\\",
      "     & \\\\",
      "    \\hline",
      "  \\end{tabular}",
      "\\end{table}",
    ].join("\n"),
  );
  assert.deepEqual(snippet.packages, ["float"]);
  assert.match(
    tableSnippet({ rows: 1, columns: 1, starred: true }).text,
    /^\\begin\{table\*\}[\s\S]*\\end\{table\*\}$/,
  );
});

test("captions escape text but keep commands and math", () => {
  assert.equal(
    latexCaption("50% of R&D_x #1 \\emph{a} $x_1^2$ ^"),
    "50\\% of R\\&D\\_x \\#1 \\emph{a} $x_1^2$ \\textasciicircum{}",
  );
  assert.equal(latexCaption("price \\$5 a_b"), "price \\$5 a\\_b");
  assert.equal(captionProblem("ok {nested {braces}}"), undefined);
  assert.equal(captionProblem("\\{ escaped"), undefined);
  assert.match(captionProblem("oops {") ?? "", /Braces/);
  assert.match(captionProblem("math $x") ?? "", /\$/);
  assert.equal(captionProblem("costs \\$5"), undefined);
});

test("labels come from captions and stay unique", () => {
  assert.equal(
    labelFromCaption("fig", "Growth by région, $x^2$ and \\emph{more}"),
    "fig:growth-by-region-and-more",
  );
  assert.equal(labelFromCaption("tab", "  "), "");
  assert.equal(
    labelFromCaption(
      "tab",
      "A very long caption that keeps going well past any sensible label",
    ),
    "tab:a-very-long-caption-that-keeps",
  );
  assert.equal(uniqueLabel("fig:a", ["fig:b"]), "fig:a");
  assert.equal(uniqueLabel("fig:a", ["fig:a", "fig:a-2"]), "fig:a-3");
  assert.equal(validLabel("fig:growth-1"), true);
  assert.equal(validLabel("fig:has space"), false);
  assert.equal(validLabel("fig:{x}"), false);
});

test("placements and widths are validated", () => {
  for (const placement of ["", "htbp", "h", "!t", "H", "tp"])
    assert.equal(validFloatPlacement(placement), true, placement);
  for (const placement of ["hH", "x", "hh", "!H"])
    assert.equal(validFloatPlacement(placement), false, placement);
  assert.equal(validFloatPlacement("tp", true), true);
  assert.equal(validFloatPlacement("H", true), false);
  assert.equal(validFloatPlacement("htbp", true), false);
  for (const width of ["0.8\\linewidth", "\\textwidth", "6cm", ".5in", "12 pt"])
    assert.equal(validLength(width), true, width);
  for (const width of ["80%", "wide", "6", "\\linewidth0.5"])
    assert.equal(validLength(width), false, width);
});

test("graphics paths are relative to the main file's folder", () => {
  assert.equal(graphicsPath("images/a.png"), "images/a.png");
  assert.equal(graphicsPath("images/a.png", "main.tex"), "images/a.png");
  assert.equal(
    graphicsPath("src/images/a.png", "src/main.tex"),
    "images/a.png",
  );
  assert.equal(graphicsPath("images/a.png", "src/main.tex"), "../images/a.png");
});

test("inserting a snippet is one undo step and lands the cursor", () => {
  const view = editor("Before\n\nAfter", EditorSelection.single(7));
  assert.equal(
    view.run(insertLatexSnippet(tableSnippet({ rows: 1, columns: 2 }))),
    true,
  );
  assert.equal(
    withCursor(view.state),
    [
      "Before",
      "\\begin{table}[htbp]",
      "  \\centering",
      "  \\begin{tabular}{ll}",
      "    \\toprule",
      "    | & \\\\",
      "    \\bottomrule",
      "  \\end{tabular}",
      "\\end{table}",
      "After",
    ].join("\n"),
  );
  view.run(undo);
  assert.equal(view.state.doc.toString(), "Before\n\nAfter");
});

test("snippets start on their own line and keep the line's indentation", () => {
  const view = editor("  text here", EditorSelection.single(6));
  view.run(insertLatexSnippet(figureSnippet({ path: "a.png", width: "" })));
  assert.equal(
    withCursor(view.state),
    [
      "  text",
      "  \\begin{figure}[htbp]",
      "    \\centering",
      "    \\includegraphics{a.png}",
      "  \\end{figure}|",
      "   here",
    ].join("\n"),
  );

  const indented = editor("    ", EditorSelection.single(4));
  indented.run(insertLatexSnippet(figureSnippet({ width: "" })));
  assert.equal(
    withCursor(indented.state),
    [
      "    \\begin{figure}[htbp]",
      "      \\centering",
      "      \\includegraphics{|}",
      "    \\end{figure}",
    ].join("\n"),
  );
});

test("inserting replaces the selection and refuses read-only documents", () => {
  const view = editor("x SELECTED y", EditorSelection.single(2, 10));
  view.run(insertLatexSnippet({ text: "A", cursor: 1, packages: [] }));
  assert.equal(withCursor(view.state), "x \nA|\n y");
  const readOnly = EditorState.create({
    doc: "",
    extensions: EditorState.readOnly.of(true),
  });
  assert.equal(
    insertLatexSnippet({ text: "A", cursor: 1, packages: [] })({
      state: readOnly,
      dispatch: () => assert.fail("dispatched"),
    }),
    false,
  );
});
