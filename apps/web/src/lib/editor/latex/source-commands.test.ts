import { expect, it } from "bun:test";

import {
  EditorState,
  Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

import { latexActions } from "./source-commands.ts";

/** The parts of a view that the commands use, as there is no page here. */
function open(doc: string, anchor: number, head = anchor) {
  const view = {
    state: EditorState.create({ doc, selection: { anchor, head } }),
    dispatch(...specs: (Transaction | TransactionSpec)[]) {
      const [first] = specs;
      view.state =
        first instanceof Transaction
          ? first.state
          : view.state.update(...(specs as TransactionSpec[])).state;
    },
    focus() {},
  };
  return view as unknown as EditorView;
}

it("wraps the selection in a command, and unwraps it again", () => {
  const view = open("a word here", 2, 6);
  latexActions(view).bold.run();
  expect(view.state.doc.toString()).toBe("a \\textbf{word} here");
  expect(
    view.state.sliceDoc(
      view.state.selection.main.from,
      view.state.selection.main.to,
    ),
  ).toBe("word");

  latexActions(view).bold.run();
  expect(view.state.doc.toString()).toBe("a word here");
});

it("puts the caret inside an empty command", () => {
  const view = open("", 0);
  latexActions(view).section.run();
  expect(view.state.doc.toString()).toBe("\\section{}");
  expect(view.state.selection.main.head).toBe("\\section{".length);
});

it("inserts a block on lines of its own and selects its first blank", () => {
  const view = open("Text", 4);
  latexActions(view).bullets.run();
  expect(view.state.doc.toString()).toBe(
    "Text\n\\begin{itemize}\n  \\item item\n\\end{itemize}",
  );
  const { from, to } = view.state.selection.main;
  expect(view.state.sliceDoc(from, to)).toBe("item");
});

it("keeps the braces of a figure's options", () => {
  const view = open("", 0);
  latexActions(view).figure.run();
  expect(view.state.doc.toString()).toContain(
    "\\includegraphics[width=0.8\\textwidth]{image}",
  );
  expect(view.state.doc.toString()).toContain("\\label{fig:label}");
});
