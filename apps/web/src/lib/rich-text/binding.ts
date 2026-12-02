import { SourceMap } from "@texfolia/rich-text/source-map";
import type { Editor } from "@tiptap/core";
import {
  Fragment,
  type Node as ProseMirrorNode,
  type Schema,
  Slice,
} from "@tiptap/pm/model";
import {
  type EditorState,
  Selection,
  TextSelection,
  type Transaction,
} from "@tiptap/pm/state";
import { diffChars } from "diff";
import type { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";

/** How a visual editor reads and writes its source text. */
export type SourceFormat = {
  /** Parses with the editor's schema, which its node views extend. */
  parse: (source: string, schema: Schema) => ProseMirrorNode;
  serialize: (doc: ProseMirrorNode, map?: SourceMap) => string;
};

/** The shared text a visual editor edits, as `CollaborativeFile` has it. */
export type SourceText = {
  doc: Y.Doc;
  text: Y.Text;
  undoManager?: Y.UndoManager;
  awareness?: Awareness;
};

export type TextChange = { from: number; to: number; insert: string };

/** Marks transactions that bring the editor up to date with the source. */
export const sourceSyncMeta = "texfolia/sourceSync";

const maxDiffLength = 20_000;

/**
 * The edits, in order, that turn `before` into `after`. Text both have stays,
 * so positions anchored in it (comments, cursors) stay too.
 */
export function textChanges(before: string, after: string): TextChange[] {
  if (before === after) return [];
  let start = 0;
  const shortest = Math.min(before.length, after.length);
  while (start < shortest && before[start] === after[start]) start++;
  let end = 0;
  while (
    end < shortest - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  )
    end++;
  const removed = before.slice(start, before.length - end);
  const added = after.slice(start, after.length - end);
  if (!removed || !added || removed.length + added.length > maxDiffLength)
    return [{ from: start, to: start + removed.length, insert: added }];
  const changes: TextChange[] = [];
  let position = start;
  for (const part of diffChars(removed, added)) {
    const last = changes.at(-1);
    if (part.removed) {
      if (last && last.to === position) last.to += part.value.length;
      else
        changes.push({
          from: position,
          to: position + part.value.length,
          insert: "",
        });
      position += part.value.length;
    } else if (part.added) {
      if (last && last.to === position) last.insert += part.value;
      else changes.push({ from: position, to: position, insert: part.value });
    } else position += part.value.length;
  }
  return changes;
}

/** Applies changes from `textChanges` to a shared text. */
export function applyTextChanges(text: Y.Text, changes: readonly TextChange[]) {
  for (const change of [...changes].reverse()) {
    if (change.to > change.from)
      text.delete(change.from, change.to - change.from);
    if (change.insert) text.insert(change.from, change.insert);
  }
}

/**
 * A transaction that turns the editor's document into `next`, replacing only
 * what differs so the selection and unchanged nodes stay where they are.
 */
export function patchDocument(
  state: EditorState,
  next: ProseMirrorNode,
): Transaction | null {
  const current = state.doc;
  const start = current.content.findDiffStart(next.content);
  if (start === null) return null;
  const ends = current.content.findDiffEnd(next.content);
  let endA = ends?.a ?? current.content.size;
  let endB = ends?.b ?? next.content.size;
  const overlap = start - Math.min(endA, endB);
  if (overlap > 0) {
    endA += overlap;
    endB += overlap;
  }
  const tr = state.tr;
  try {
    tr.replace(start, endA, next.slice(start, endB));
  } catch {
    // Replaced whole below.
  }
  if (!tr.doc.eq(next)) {
    const whole = state.tr;
    whole.replaceWith(0, current.content.size, next.content);
    return whole.setMeta(sourceSyncMeta, true).setMeta("addToHistory", false);
  }
  return tr.setMeta(sourceSyncMeta, true).setMeta("addToHistory", false);
}

/** An empty paragraph the cursor is in, which source cannot hold. */
function cursorParagraph(state: EditorState) {
  const { $from, empty } = state.selection;
  const parent = $from.parent;
  if (!empty || parent.type.name !== "paragraph" || parent.content.size)
    return null;
  return { node: parent, pos: $from.before() };
}

/** Puts an empty paragraph into `next` at a source offset. */
function withParagraph(
  next: ProseMirrorNode,
  map: SourceMap,
  offset: number,
  paragraph: ProseMirrorNode,
) {
  let pos = map.toPosition(offset);
  let $pos = next.resolve(Math.min(pos, next.content.size));
  while ($pos.depth > 0 && $pos.parent.inlineContent) {
    pos = $pos.before();
    $pos = next.resolve(pos);
  }
  // Before the block there, unless that block starts before the offset.
  const after = $pos.nodeAfter;
  if (after && map.toSource(pos) < offset) {
    pos += after.nodeSize;
    $pos = next.resolve(pos);
  }
  const index = $pos.index();
  if (!$pos.parent.canReplaceWith(index, index, paragraph.type)) return next;
  return next.replace(pos, pos, new Slice(Fragment.from(paragraph), 0, 0));
}

/**
 * Keeps a Tiptap editor and a shared `Y.Text` in step. The text is what is
 * stored; the editor is a view of it. Local edits are written to the text as
 * the smallest character changes, so comment anchors and collaborators'
 * cursors in unchanged text stay put. Changes from anywhere else (peers,
 * undo, source mode, the assistant) are parsed and patched into the editor.
 */
const maps = new WeakMap<SourceFormat, WeakMap<ProseMirrorNode, SourceMap>>();

/** Where each position of `doc` is in its source, cached per document. */
export function sourceMapFor(format: SourceFormat, doc: ProseMirrorNode) {
  let cache = maps.get(format);
  if (!cache) maps.set(format, (cache = new WeakMap()));
  let map = cache.get(doc);
  if (!map) {
    map = new SourceMap();
    format.serialize(doc, map);
    cache.set(doc, map);
  }
  return map;
}

export class SourceBinding {
  private settle: ReturnType<typeof setTimeout> | undefined;
  private destroyed = false;

  constructor(
    readonly editor: Editor,
    readonly source: SourceText,
    readonly format: SourceFormat,
  ) {
    source.undoManager?.addTrackedOrigin(this);
    source.text.observe(this.textChanged);
    editor.on("update", this.editorChanged);
    this.reconcile();
  }

  destroy() {
    this.destroyed = true;
    clearTimeout(this.settle);
    this.source.text.unobserve(this.textChanged);
    this.editor.off("update", this.editorChanged);
    this.source.undoManager?.removeTrackedOrigin(this);
  }

  /** The source offset of an editor position. */
  toSource(pos: number, bias: -1 | 1 = 1) {
    return this.currentMap().toSource(pos, bias);
  }

  /** The editor position of a source offset. */
  toPosition(offset: number) {
    return Math.min(
      this.currentMap().toPosition(offset),
      this.editor.state.doc.content.size,
    );
  }

  /** The source of `from`–`to` in the editor, without the space around it. */
  sourceRange(from: number, to: number) {
    const start = this.toSource(from, 1);
    return { from: start, to: Math.max(start, this.toSource(to, -1)) };
  }

  currentMap() {
    return sourceMapFor(this.format, this.editor.state.doc);
  }

  /** Puts the cursor, or a selection, at source offsets. */
  selectSource(anchor: number, head = anchor) {
    const { state, view } = this.editor;
    const resolve = (offset: number) =>
      Selection.near(state.doc.resolve(this.toPosition(offset)));
    const start = resolve(anchor);
    const end = head === anchor ? start : resolve(head);
    view.dispatch(
      state.tr
        .setSelection(
          head === anchor
            ? start
            : TextSelection.between(start.$anchor, end.$head),
        )
        .scrollIntoView()
        .setMeta(sourceSyncMeta, true),
    );
  }

  /**
   * Replaces source text directly, as one undo step, and puts the cursor
   * after it. Used for anything inserted as source: citations, figures,
   * symbols, pasted tables and images, and edits of raw nodes.
   */
  editSource(from: number, to: number, insert: string, select = true) {
    const { doc, text, undoManager } = this.source;
    undoManager?.stopCapturing();
    doc.transact(() => {
      if (to > from) text.delete(from, to - from);
      if (insert) text.insert(from, insert);
    });
    undoManager?.stopCapturing();
    if (select && !this.destroyed) this.selectSource(from + insert.length);
  }

  private textChanged = (_event: Y.YTextEvent, transaction: Y.Transaction) => {
    if (transaction.origin === this || this.destroyed) return;
    this.reconcile();
  };

  private editorChanged = ({ transaction }: { transaction: Transaction }) => {
    if (this.destroyed || transaction.getMeta(sourceSyncMeta)) return;
    const { doc, text } = this.source;
    const next = this.format.serialize(this.editor.state.doc);
    const current = text.toString();
    if (next !== current) {
      const changes = textChanges(current, next);
      doc.transact(() => applyTextChanges(text, changes), this);
    }
    // Shows what the source now means once typing pauses, such as two
    // paragraphs a deleted blank line has joined.
    clearTimeout(this.settle);
    this.settle = setTimeout(() => this.reconcile(), 800);
  };

  /** Brings the editor in line with the source text. */
  reconcile() {
    if (this.destroyed || this.editor.isDestroyed) return;
    const view = this.editor.view;
    const state = this.editor.state;
    if (view.composing) {
      clearTimeout(this.settle);
      this.settle = setTimeout(() => this.reconcile(), 300);
      return;
    }
    let next = this.format.parse(
      this.source.text.toString(),
      this.editor.schema,
    );
    const kept = cursorParagraph(state);
    if (kept) {
      const offset = this.toSource(kept.pos);
      const nextMap = new SourceMap();
      this.format.serialize(next, nextMap);
      next = withParagraph(next, nextMap, offset, kept.node);
    }
    const tr = patchDocument(state, next);
    if (tr) view.dispatch(tr);
  }
}
