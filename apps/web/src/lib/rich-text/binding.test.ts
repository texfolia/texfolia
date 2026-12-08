import { describe, expect, test } from "bun:test";

import type { Editor } from "@tiptap/core";
import { EditorState, TextSelection, type Transaction } from "@tiptap/pm/state";
import type { DecorationSet } from "@tiptap/pm/view";
import { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";

import { latexSchema } from "#/lib/rich-text/latex/schema";
import { serializeLatex } from "#/lib/rich-text/latex/serialize";
import { serializeMarkdown } from "#/lib/rich-text/markdown/convert";
import { markdownSchema } from "#/lib/rich-text/markdown/schema";

import {
  applyTextChanges,
  SourceBinding,
  type SourceFormat,
  sourceMapFor,
  sourceSyncMeta,
  textChanges,
} from "./binding";
import {
  refreshDecorations,
  SourceDecorations,
  type SourceRange,
} from "./decorations";
import { latexFormat, markdownFormat } from "./formats";

const latex = latexFormat;
const markdown = markdownFormat;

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

  test("avoids full-document serialize and parse on keystrokes in a 50+ KiB doc", () => {
    const paragraphs: string[] = [
      "\\documentclass{article}\n\\begin{document}\n",
    ];
    for (let i = 0; i < 350; i++) {
      paragraphs.push(
        `\\section{Section ${i}}\nLorem ipsum dolor sit amet, consectetur adipiscing elit. Paragraph number ${i} with $x_${i} + y_${i} = z_${i}$ and more prose to exceed fifty kilobytes easily.\n\n`,
      );
    }
    paragraphs.push("\\end{document}\n");
    const largeSource = paragraphs.join("");

    expect(largeSource.length).toBeGreaterThan(50_000);

    let fullSerializeCalls = 0;
    let parseCalls = 0;
    let blockSerializeCalls = 0;
    const spiedFormat: SourceFormat = {
      parse: (src, schema) => {
        parseCalls++;
        return latex.parse(src, schema);
      },
      serialize: (doc, map) => {
        fullSerializeCalls++;
        return latex.serialize(doc, map);
      },
      serializeBlock: (node, pos, map) => {
        blockSerializeCalls++;
        return latex.serializeBlock!(node, pos, map);
      },
      blockSeparator: latex.blockSeparator,
    };

    const doc = new Y.Doc();
    const text = doc.getText("source");
    text.insert(0, largeSource);
    const undoManager = new Y.UndoManager(text);
    const editor = new FakeEditor(latex.parse(largeSource, latexSchema));
    const binding = new SourceBinding(
      editor as unknown as Editor,
      { doc, text, undoManager },
      spiedFormat,
    );

    // Reset counters after initial reconcile.
    fullSerializeCalls = 0;
    parseCalls = 0;
    blockSerializeCalls = 0;

    // Type 10 characters in the middle of the document.
    const pos = find(editor, "Paragraph number 125");
    for (const ch of "Hello 100%") {
      const current = find(editor, "Paragraph number 125");
      editor.dispatch(editor.state.tr.insertText(ch, current));
    }

    expect(fullSerializeCalls).toBe(0);
    expect(parseCalls).toBe(0);
    // Only 1 block serialized per keystroke (10 total, not 10 * 500 blocks).
    expect(blockSerializeCalls).toBe(10);
    expect(text.toString()).toBe(serializeLatex(editor.state.doc));
    expect(text.toString()).toContain("Hello 100\\%Paragraph number 125");

    // Position and cursor lookups also avoid full serialization.
    const offset = binding.toSource(pos);

    expect(offset).toBeGreaterThan(20_000);

    const cursor = binding.cursorPosition(pos);

    expect(cursor.line).toBeGreaterThan(200);
    expect(fullSerializeCalls).toBe(0);

    binding.destroy();
  });

  test("handles block splits, joins, and deletions incrementally", () => {
    const initial = "\\section{One}\nAlpha.\n\nBeta.\n\nGamma.\n";
    const { editor, text, binding } = setup(initial);

    // Split "Beta." into "Be" and "ta."
    const splitAt = find(editor, "ta.");
    editor.dispatch(editor.state.tr.split(splitAt));

    expect(text.toString()).toBe(serializeLatex(editor.state.doc));
    expect(text.toString()).toContain("Be\n\nta.");

    // Delete the last block ("Gamma.")
    const lastStart =
      editor.state.doc.content.size - editor.state.doc.lastChild!.nodeSize;
    editor.dispatch(
      editor.state.tr.delete(lastStart, editor.state.doc.content.size),
    );

    expect(text.toString()).toBe(serializeLatex(editor.state.doc));
    expect(text.toString()).not.toContain("Gamma");

    binding.destroy();
  });

  test("incremental toSource, toPosition, and cursorPosition match full SourceMap", () => {
    const complexLatex = [
      "\\documentclass{article}",
      "\\begin{document}",
      "\\section{Intro}\\label{sec:intro}",
      "Hello \\textbf{world} with $E=mc^2$ and 100\\%.",
      "",
      "\\begin{itemize}",
      "  \\item First item",
      "  \\item Second item",
      "\\end{itemize}",
      "",
      "Final paragraph.",
      "\\end{document}",
      "",
    ].join("\n");

    const complexMarkdown = [
      "# Title",
      "",
      "Ask @[Ann](mention:u1) about **bold** and `code`.",
      "",
      "- Item one",
      "- Item two",
      "",
      "```ts",
      "const x = 1;",
      "```",
      "",
      "End.",
      "",
    ].join("\n");

    const naiveLineCol = (src: string, offset: number) => {
      let line = 1;
      let lastNl = -1;
      for (let i = 0; i < offset && i < src.length; i++) {
        if (src[i] === "\n") {
          line++;
          lastNl = i;
        }
      }
      return { line, column: offset - lastNl };
    };

    for (const [src, fmt] of [
      [complexLatex, latex],
      [complexMarkdown, markdown],
    ] as const) {
      const { editor, binding, text } = setup(src, fmt);
      const checkAll = () => {
        const currentDoc = editor.state.doc;
        const fullSrc = text.toString();
        const fullMap = sourceMapFor(fmt, currentDoc);
        for (let pos = 0; pos <= currentDoc.content.size; pos++) {
          expect(binding.toSource(pos, 1)).toBe(fullMap.toSource(pos, 1));
          expect(binding.toSource(pos, -1)).toBe(fullMap.toSource(pos, -1));
          expect(binding.cursorPosition(pos)).toEqual(
            naiveLineCol(fullSrc, fullMap.toSource(pos, 1)),
          );
        }
        for (let offset = 0; offset <= fullSrc.length; offset++) {
          expect(binding.toPosition(offset)).toBe(
            Math.min(fullMap.toPosition(offset), currentDoc.content.size),
          );
        }
      };

      checkAll();
      // Edit locally without reconcile and verify again.
      const editPos = find(editor, fmt === latex ? "world" : "bold");
      editor.dispatch(editor.state.tr.insertText("edited ", editPos));
      checkAll();
      binding.destroy();
    }
  });

  test("re-parses only dirty blocks on settle in markdown", async () => {
    const note = "# Heading\n\nFirst paragraph.\n\nSecond paragraph.\n";
    let parsedSources: string[] = [];
    const spiedMarkdown: SourceFormat = {
      ...markdown,
      parse: (src, schema) => {
        parsedSources.push(src);
        return markdown.parse(src, schema);
      },
    };
    const doc = new Y.Doc();
    const text = doc.getText("source");
    text.insert(0, note);
    const editor = new FakeEditor(markdown.parse(note, markdownSchema));
    const binding = new SourceBinding(
      editor as unknown as Editor,
      { doc, text },
      spiedMarkdown,
      10,
    );
    parsedSources = [];

    const at = find(editor, "Second");
    editor.dispatch(editor.state.tr.insertText("*italic* ", at));

    expect(text.toString()).toContain("*italic* Second paragraph.");

    // Wait for the settle timer.
    await Bun.sleep(30);

    expect(parsedSources.length).toBe(1);
    // Only the edited block was parsed, not the whole document.
    expect(parsedSources[0]).toBe("*italic* Second paragraph.\n");
    expect(text.toString()).toBe(serializeMarkdown(editor.state.doc));

    // Verify italic mark was applied.
    let foundItalic = false;
    editor.state.doc.descendants((node) => {
      if (node.isText && node.text === "italic") {
        foundItalic = node.marks.some((mark) => mark.type.name === "italic");
      }
    });

    expect(foundItalic).toBe(true);

    binding.destroy();
  });
});

describe("SourceDecorations", () => {
  test("maps decorations through tr.mapping on local edits without calling sourceMapFor", () => {
    const src = "\\section{Intro}\nHello world.\n\nSecond paragraph.\n";
    const ydoc = new Y.Doc();
    const ytext = ydoc.getText("source");
    ytext.insert(0, src);
    const awareness = new Awareness(ydoc);
    let serializeCalls = 0;
    const spiedFormat: SourceFormat = {
      ...latex,
      serialize: (doc, map) => {
        serializeCalls++;
        return latex.serialize(doc, map);
      },
    };

    const wordStart = src.indexOf("world");
    const commentRanges: SourceRange[] = [
      { id: "c1", from: wordStart, to: wordStart + 5 },
    ];

    const extension = SourceDecorations.configure({
      format: spiedFormat,
      doc: ydoc,
      text: ytext,
      awareness,
      comments: () => ({ ranges: commentRanges }),
    });
    const plugins = extension.config.addProseMirrorPlugins!.call({
      name: extension.name,
      options: extension.options,
      storage: {},
      editor: {} as Editor,
      type: null,
      parent: undefined,
    });
    const plugin = plugins[0]!;

    const initialDoc = latex.parse(src, latexSchema);
    let state = EditorState.create({ doc: initialDoc, plugins: [plugin] });

    // Initial decoration for "world".
    const initialDecos = plugin.getState(state) as DecorationSet;
    const [initialComment] = initialDecos.find();

    expect(initialComment).toBeDefined();
    expect(
      state.doc.textBetween(initialComment!.from, initialComment!.to),
    ).toBe("world");

    // Reset counter after init.
    serializeCalls = 0;

    // Insert text before "world" (local keystroke, no sourceSyncMeta).
    let helloPos = -1;
    state.doc.descendants((node, pos) => {
      if (helloPos < 0 && node.isText && node.text?.includes("Hello"))
        helloPos = pos;
    });
    state = state.apply(state.tr.insertText("Well, ", helloPos));

    // Local edit MUST NOT serialize the document to rebuild decorations.
    expect(serializeCalls).toBe(0);

    // Comment decoration should have shifted by +6 and still cover "world".
    const mappedDecos = plugin.getState(state) as DecorationSet;
    const [mappedComment] = mappedDecos.find();

    expect(mappedComment).toBeDefined();
    expect(mappedComment!.from).toBe(initialComment!.from + 6);
    expect(mappedComment!.to).toBe(initialComment!.to + 6);
    expect(state.doc.textBetween(mappedComment!.from, mappedComment!.to)).toBe(
      "world",
    );

    // Explicit refreshDecorations DOES rebuild.
    let dispatched: Transaction | null = null;
    refreshDecorations((tr) => {
      dispatched = tr;
    }, state);

    expect(dispatched).not.toBeNull();

    state = state.apply(dispatched!);

    expect(serializeCalls).toBe(1);

    awareness.destroy();
  });

  test("skips duplicate mount parse when initialSource matches and throttles remote Yjs edits", async () => {
    const docA = new Y.Doc();
    const textA = docA.getText("source");
    const initial = "\\section{Intro}\nHello world.\n";
    textA.insert(0, initial);

    const docB = new Y.Doc();
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));
    const textB = docB.getText("source");

    let parseCalls = 0;
    const countedFormat: SourceFormat = {
      ...latex,
      parse(src, schema) {
        parseCalls++;
        return latex.parse(src, schema);
      },
    };

    const editor = new FakeEditor(countedFormat.parse(initial, latexSchema));

    expect(parseCalls).toBe(1);

    const binding = new SourceBinding(
      editor as unknown as Editor,
      { doc: docA, text: textA },
      countedFormat,
      800,
      initial,
      20,
    );

    expect(parseCalls).toBe(1);

    for (const ch of ["!", "?", "."]) {
      const sv = Y.encodeStateVector(docA);
      textB.insert(textB.length, ch);
      Y.applyUpdate(docA, Y.encodeStateAsUpdate(docB, sv));
    }

    expect(parseCalls).toBe(1);

    await new Promise((resolve) => setTimeout(resolve, 40));

    expect(parseCalls).toBe(2);
    expect(serializeLatex(editor.state.doc)).toBe(`${initial}!?.`);

    binding.destroy();
    docA.destroy();
    docB.destroy();
  });
});
