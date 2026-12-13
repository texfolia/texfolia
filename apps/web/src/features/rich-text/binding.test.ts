import { describe, expect, test } from "bun:test";

import type { Editor } from "@tiptap/core";
import { EditorState, TextSelection, type Transaction } from "@tiptap/pm/state";
import { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";

import { serializeMarkdown } from "#/features/rich-text/markdown/convert";
import { markdownSchema } from "#/features/rich-text/markdown/schema";

import {
  applyTextChanges,
  SourceBinding,
  type SourceFormat,
  sourceSyncMeta,
  textChanges,
} from "./binding";
import { markdownFormat } from "./formats";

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

  constructor(source: string) {
    this.state = EditorState.create({
      doc: markdownFormat.parse(source, markdownSchema),
    });
  }

  on(
    event: string,
    listener: (event: { transaction: Transaction }) => void,
  ) {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener);
  }

  off(
    event: string,
    listener: (event: { transaction: Transaction }) => void,
  ) {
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

function setup(source: string, format: SourceFormat = markdownFormat) {
  const doc = new Y.Doc();
  const text = doc.getText("source");
  text.insert(0, source);
  const undoManager = new Y.UndoManager(text);
  const editor = new FakeEditor(source);
  const awareness = new Awareness(doc);
  const binding = new SourceBinding(
    editor as unknown as Editor,
    { doc, text, undoManager, awareness },
    format,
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
