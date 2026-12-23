import { describe, expect, test } from "bun:test";

import type { Editor } from "@tiptap/core";
import type { Schema } from "@tiptap/pm/model";
import { EditorState, TextSelection, type Transaction } from "@tiptap/pm/state";
import { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";

import { latexSchema } from "#lib/editor/rich-text/latex/schema.ts";
import { serializeLatex } from "#lib/editor/rich-text/latex/serialize.ts";
import { serializeMarkdown } from "#lib/editor/rich-text/markdown/convert.ts";
import { markdownSchema } from "#lib/editor/rich-text/markdown/schema.ts";

import {
  applyTextChanges,
  SourceBinding,
  type SourceFormat,
  sourceSyncMeta,
  textChanges,
} from "./binding";
import { latexFormat, markdownFormat } from "./formats";
import { visualModeFor } from "./visual-mode";

class FakeEditor {
  state: EditorState;
  isDestroyed = false;
  isEditable = true;
  get schema() {
    return this.state.schema;
  }
  private listeners = new Map<
    string,
    Set<(event: { transaction: Transaction }) => void>
  >();
  view = {
    composing: false,
    dispatch: (tr: Transaction) => this.dispatch(tr),
  };
  commands = {
    setTextSelection: (pos: number) => {
      this.dispatch(
        this.state.tr.setSelection(TextSelection.create(this.state.doc, pos)),
      );
      return true;
    },
  };

  constructor(source: string, format: SourceFormat, schema: Schema) {
    this.state = EditorState.create({
      doc: format.parse(source, schema),
    });
  }

  on(event: string, listener: (event: { transaction: Transaction }) => void) {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener);
  }

  off(event: string, listener: (event: { transaction: Transaction }) => void) {
    this.listeners.get(event)?.delete(listener);
  }

  dispatch(tr: Transaction) {
    this.state = this.state.apply(tr);
    for (const listener of this.listeners.get("transaction") ?? [])
      listener({ transaction: tr });
    if (tr.docChanged) {
      for (const listener of this.listeners.get("update") ?? [])
        listener({ transaction: tr });
    }
  }
}

function setup(
  source: string,
  format: SourceFormat = markdownFormat,
  schema: Schema = markdownSchema,
  existing?: { doc: Y.Doc; text: Y.Text; undoManager: Y.UndoManager },
) {
  const doc = existing?.doc ?? new Y.Doc();
  const text = existing?.text ?? doc.getText("source");
  if (!existing) text.insert(0, source);
  const undoManager = existing?.undoManager ?? new Y.UndoManager(text);
  const current = text.toString();
  const editor = new FakeEditor(current, format, schema);
  const awareness = new Awareness(doc);
  const binding = new SourceBinding(
    editor as unknown as Editor,
    { doc, text, undoManager, awareness },
    format,
    800,
    current,
    0,
  );
  return { doc, text, undoManager, editor, awareness, binding };
}

function find(editor: FakeEditor, needle: string) {
  let found = -1;
  editor.state.doc.descendants((node, pos) => {
    if (found >= 0 || !node.isText || !node.text) return;
    const index = node.text.indexOf(needle);
    if (index !== -1) found = pos + index;
  });

  expect(found).toBeGreaterThanOrEqual(0);

  return found;
}

describe("visualModeFor", () => {
  test("selects latex and markdown source files and leaves others source-only", () => {
    expect(visualModeFor("main.tex")).toBe("latex");
    expect(visualModeFor("chapters/intro.LTX")).toBe("latex");
    expect(visualModeFor("README.md")).toBe("markdown");
    expect(visualModeFor("notes/plan.markdown")).toBe("markdown");
    expect(visualModeFor("refs.bib")).toBeNull();
    expect(visualModeFor("custom.sty")).toBeNull();
    expect(visualModeFor("texfolia.toml")).toBeNull();
  });
});

describe("textChanges", () => {
  test("computes minimal diffs and applies them", () => {
    const doc = new Y.Doc();
    const text = doc.getText("source");
    text.insert(0, "Hello world\n");
    const changes = textChanges("Hello world\n", "Hello brave world\n");

    expect(changes).toEqual([{ from: 6, to: 6, insert: "brave " }]);

    applyTextChanges(text, changes);

    expect(text.toString()).toBe("Hello brave world\n");
  });
});

describe("SourceBinding (markdown)", () => {
  const source = "# Heading\n\nHello **world**.\n\nSecond paragraph.\n";

  test("writes local visual edits back to Y.Text", () => {
    const { editor, text } = setup(source);
    const pos = find(editor, "world");
    editor.dispatch(editor.state.tr.insertText("brave ", pos));

    expect(text.toString()).toBe(
      "# Heading\n\nHello brave **world**.\n\nSecond paragraph.\n",
    );
  });

  test("reflects remote Y.Text updates in visual mode without writing back", () => {
    const { editor, text } = setup(source);
    let synced = 0;
    editor.on("transaction", ({ transaction }) => {
      if (transaction.getMeta(sourceSyncMeta)) synced++;
    });
    const index = text.toString().indexOf("Second");
    text.insert(index, "Very ");

    expect(synced).toBe(1);
    expect(serializeMarkdown(editor.state.doc)).toContain("Very Second");
  });

  test("maps selection to source range", () => {
    const { editor, binding } = setup(source);
    const from = find(editor, "Second");
    const range = binding.sourceRange(from, from + 6);

    expect(source.slice(range.from, range.to)).toBe("Second");
  });

  test("syncs markdown mentions as tokens", () => {
    const note = "Ask @[Ann](mention:u1) today.\n";
    const { editor, text } = setup(note);
    const mention = editor.state.schema.nodes.mention!.create({
      id: "u2",
      label: "Bo",
    });
    editor.dispatch(editor.state.tr.insert(find(editor, "today"), mention));

    expect(text.toString()).toBe(
      "Ask @[Ann](mention:u1) @[Bo](mention:u2)today.\n",
    );
  });
});

describe("SourceBinding (latex)", () => {
  const article = String.raw`\documentclass{article}
\usepackage{amsmath} % keep verbatim
\begin{document}

\section{Intro}\label{sec:intro}
Hello \textbf{world} and $E = mc^2$.

\begin{figure}[htbp]
  \centering
  \caption{Untouched figure}\label{fig:a}
\end{figure}

Second paragraph.
\end{document}
`;

  test("edits prose visually while preserving preamble, math, labels, and figures verbatim", () => {
    const { editor, text } = setup(article, latexFormat, latexSchema);
    const pos = find(editor, "Second");
    editor.dispatch(editor.state.tr.insertText("Updated ", pos));

    expect(text.toString()).toBe(
      article.replace("Second paragraph.", "Updated Second paragraph."),
    );
    expect(text.toString()).toContain("\\usepackage{amsmath} % keep verbatim");
    expect(text.toString()).toContain(
      "\\caption{Untouched figure}\\label{fig:a}",
    );
  });

  test("syncs two collaborative clients (visual and source) and survives reload and view switches", () => {
    // Client A edits in visual mode; Client B edits the same Yjs doc in source mode.
    const clientA = setup(article, latexFormat, latexSchema);
    const docB = new Y.Doc();
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(clientA.doc));
    const textB = docB.getText("source");

    clientA.doc.on("update", (update: Uint8Array, origin: unknown) => {
      if (origin !== "remote") Y.applyUpdate(docB, update, "remote");
    });
    docB.on("update", (update: Uint8Array, origin: unknown) => {
      if (origin !== "remote") Y.applyUpdate(clientA.doc, update, "remote");
    });

    // Visual edit on Client A
    const posA = find(clientA.editor, "world");
    clientA.editor.dispatch(clientA.editor.state.tr.insertText("new ", posA));

    expect(textB.toString()).toContain("Hello new \\textbf{world}");

    // Source edit on Client B
    const idxB = textB.toString().indexOf("Second paragraph.");
    textB.insert(idxB, "Peer ");

    expect(serializeLatex(clientA.editor.state.doc)).toContain(
      "Peer Second paragraph.",
    );

    // Switch Client A from visual -> source -> visual on the same collaborative doc
    clientA.binding.destroy();
    const beforeSwitch = clientA.text.toString();
    const reopened = setup("", latexFormat, latexSchema, {
      doc: clientA.doc,
      text: clientA.text,
      undoManager: clientA.undoManager,
    });

    expect(reopened.text.toString()).toBe(beforeSwitch);
    expect(serializeLatex(reopened.editor.state.doc)).toBe(beforeSwitch);

    // Reload into a fresh Y.Doc from encoded state
    const reloadedDoc = new Y.Doc();
    Y.applyUpdate(reloadedDoc, Y.encodeStateAsUpdate(clientA.doc));
    const reloadedText = reloadedDoc.getText("source");

    expect(reloadedText.toString()).toBe(beforeSwitch);
    expect(reloadedText.toString()).toContain(
      "\\begin{figure}[htbp]\n  \\centering\n  \\caption{Untouched figure}\\label{fig:a}\n\\end{figure}",
    );

    reopened.binding.destroy();
  });

  test("maps LaTeX visual selections and cursor lines back to source offsets", () => {
    const { editor, binding } = setup(article, latexFormat, latexSchema);
    const from = find(editor, "Second");
    const range = binding.sourceRange(from, from + "Second".length);

    expect(article.slice(range.from, range.to)).toBe("Second");
    expect(binding.cursorPosition(from).line).toBe(13);
  });
});
