import { describe, expect, test } from "bun:test";

import type { Editor } from "@tiptap/core";
import { EditorState, TextSelection, type Transaction } from "@tiptap/pm/state";
import * as Y from "yjs";

import {
  applyTextChanges,
  SourceBinding,
  type SourceFormat,
  sourceSyncMeta,
  textChanges,
} from "./binding";
import { parseLatex } from "./latex/parse";
import { latexSchema } from "./latex/schema";
import { serializeLatex } from "./latex/serialize";
import { parseMarkdown, serializeMarkdown } from "./markdown/convert";
import { markdownSchema } from "./markdown/schema";

const latex: SourceFormat = {
  parse: (source, schema) => parseLatex(source, schema),
  serialize: serializeLatex,
};
const markdown: SourceFormat = {
  parse: (source, schema) => parseMarkdown(source, schema),
  serialize: serializeMarkdown,
};

/** Enough of a Tiptap editor for the binding, without a DOM. */
class FakeEditor {
  state: EditorState;
  isDestroyed = false;
  get schema() {
    return this.state.schema;
  }
  private listeners = new Set<(event: { transaction: Transaction }) => void>();
  view = {
    composing: false,
    dispatch: (tr: Transaction) => this.dispatch(tr),
  };
  commands = {
    setTextSelection: (pos: number) => {
      this.dispatch(
        this.state.tr
          .setSelection(TextSelection.create(this.state.doc, pos))
          .setMeta(sourceSyncMeta, true),
      );
      return true;
    },
  };
  constructor(doc: EditorState["doc"]) {
    this.state = EditorState.create({ doc });
  }
  on(
    _event: "update",
    listener: (event: { transaction: Transaction }) => void,
  ) {
    this.listeners.add(listener);
  }
  off(
    _event: "update",
    listener: (event: { transaction: Transaction }) => void,
  ) {
    this.listeners.delete(listener);
  }
  dispatch(tr: Transaction) {
    this.state = this.state.apply(tr);
    if (tr.docChanged)
      for (const listener of this.listeners) listener({ transaction: tr });
  }
}

function setup(source: string, format = latex) {
  const doc = new Y.Doc();
  const text = doc.getText("source");
  text.insert(0, source);
  const undoManager = new Y.UndoManager(text);
  const schema = format === markdown ? markdownSchema : latexSchema;
  const editor = new FakeEditor(format.parse(source, schema));
  const binding = new SourceBinding(
    editor as unknown as Editor,
    { doc, text, undoManager },
    format,
  );
  return { doc, text, undoManager, editor, binding };
}

/** The editor position of the first occurrence of `needle` in its text. */
function find(editor: FakeEditor, needle: string) {
  let found = -1;
  editor.state.doc.descendants((node, pos) => {
    if (found >= 0) return false;
    const at = node.isText ? (node.text ?? "").indexOf(needle) : -1;
    if (at >= 0) found = pos + at;
    return true;
  });
  if (found < 0) throw new Error(`${needle} not found`);
  return found;
}

describe("textChanges", () => {
  test("keeps unchanged text between edits", () => {
    const before = "a word b";
    const after = "a \\textbf{word} b";
    const changes = textChanges(before, after);
    expect(changes).toEqual([
      { from: 2, to: 2, insert: "\\textbf{" },
      { from: 6, to: 6, insert: "}" },
    ]);
    const doc = new Y.Doc();
    const text = doc.getText();
    text.insert(0, before);
    applyTextChanges(text, changes);
    expect(text.toString()).toBe(after);
  });
});

describe("SourceBinding", () => {
  const source = "\\section{Intro}\nHello world.\n\nSecond paragraph.\n";

  test("writes typing to the shared text", () => {
    const { editor, text } = setup(source);
    const at = find(editor, "world");
    editor.dispatch(editor.state.tr.insertText("100% ", at));
    expect(text.toString()).toBe(
      "\\section{Intro}\nHello 100\\% world.\n\nSecond paragraph.\n",
    );
  });

  test("keeps comment anchors in text around a formatting change", () => {
    const { editor, text, doc } = setup(source);
    const anchor = Y.createRelativePositionFromTypeIndex(
      text,
      source.indexOf("world"),
    );
    const from = find(editor, "world");
    const bold = editor.state.schema.marks.bold!.create();
    editor.dispatch(editor.state.tr.addMark(from, from + 5, bold));
    expect(text.toString()).toContain("Hello \\textbf{world}.");
    const index = Y.createAbsolutePositionFromRelativePosition(
      anchor,
      doc,
    )?.index;
    expect(text.toString().slice(index, (index ?? 0) + 5)).toBe("world");
  });

  test("shows a collaborator's source edits and keeps the cursor", () => {
    const { editor, text } = setup(source);
    const cursor = find(editor, "paragraph");
    editor.dispatch(
      editor.state.tr.setSelection(
        TextSelection.create(editor.state.doc, cursor),
      ),
    );
    // A peer in source mode adds a sentence to the first paragraph.
    text.insert(source.indexOf("world.") + "world.".length, " More $x$.");
    expect(editor.state.doc.child(1).textContent).toBe("Hello world. More .");
    const { from } = editor.state.selection;
    expect(editor.state.doc.textBetween(from, from + 9)).toBe("paragraph");
  });

  test("undoes visual edits through the shared undo manager", () => {
    const { editor, text, undoManager } = setup(source);
    editor.dispatch(editor.state.tr.insertText("!", find(editor, "world") + 5));
    expect(text.toString()).toContain("world!.");
    undoManager.undo();
    expect(text.toString()).toBe(source);
    expect(editor.state.doc.child(1).textContent).toBe("Hello world.");
  });

  test("keeps the empty paragraph the cursor is in", () => {
    const { editor, binding } = setup(source);
    const end = editor.state.doc.content.size;
    const paragraph = editor.state.schema.nodes.paragraph!.create();
    const tr = editor.state.tr.insert(end, paragraph);
    tr.setSelection(TextSelection.create(tr.doc, end + 1));
    editor.dispatch(tr);
    binding.reconcile();
    expect(editor.state.doc.lastChild?.content.size).toBe(0);
    expect(editor.state.selection.$from.parent).toBe(
      editor.state.doc.lastChild!,
    );
  });

  test("maps the selection to source for comments", () => {
    const { editor, binding } = setup(source);
    const from = find(editor, "world");
    const range = binding.sourceRange(from, from + 5);
    expect(source.slice(range.from, range.to)).toBe("world");
  });

  test("edits raw source in place", () => {
    const { editor, binding, text } = setup(source);
    const at = binding.toSource(find(editor, "Second"));
    binding.editSource(at, at, "See \\cite{knuth}. ");
    expect(text.toString()).toContain("See \\cite{knuth}. Second");
    const kinds: string[] = [];
    editor.state.doc.descendants((node) => {
      if (node.type.name === "latex") kinds.push(String(node.attrs.kind));
    });
    expect(kinds).toContain("cite");
  });

  test("syncs scratchpad mentions as tokens", () => {
    const note = "Ask @[Ann](mention:u1) today.\n";
    const { editor, text } = setup(note, markdown);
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
