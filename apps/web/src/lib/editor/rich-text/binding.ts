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
import type * as Y from "yjs";

import { SourceMap } from "#lib/editor/rich-text/source-map.ts";

/** How a visual editor reads and writes its source text. */
export type SourceFormat = {
  /** Parses with the editor's schema, which its node views extend. */
  parse: (source: string, schema: Schema) => ProseMirrorNode;
  serialize: (doc: ProseMirrorNode, map?: SourceMap) => string;
  /** Serializes one top-level block without its trailing separator. */
  serializeBlock?: (
    node: ProseMirrorNode,
    pos?: number,
    map?: SourceMap,
  ) => string;
  /** The separator written after `previous`, before `next` (or end of doc). */
  blockSeparator?: (
    previous: ProseMirrorNode,
    next: ProseMirrorNode | null,
  ) => string;
  /** Whether local edits can introduce syntax that needs re-parsing on pause. */
  reparseLocalBlocks?: boolean;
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
function patchDocument(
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
 * undo, source mode, the agent) are parsed and patched into the editor.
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

type BlockEntry = {
  node: ProseMirrorNode;
  body: string;
  sep: string;
  srcLength: number;
  newlines: number;
  lastNewline: number;
  map?: SourceMap;
  dirty?: boolean;
};

function newlineStats(body: string, sep: string) {
  let newlines = 0;
  let lastNewline = -1;
  for (let at = body.indexOf("\n"); at >= 0; at = body.indexOf("\n", at + 1)) {
    newlines++;
    lastNewline = at;
  }
  for (let at = sep.indexOf("\n"); at >= 0; at = sep.indexOf("\n", at + 1)) {
    newlines++;
    lastNewline = body.length + at;
  }
  return { newlines, lastNewline };
}

function makeBlockEntry(
  node: ProseMirrorNode,
  next: ProseMirrorNode | null,
  format: SourceFormat,
  cachedBody?: string,
  cachedMap?: SourceMap,
): BlockEntry {
  const body = cachedBody ?? format.serializeBlock!(node, 0);
  const sep = format.blockSeparator!(node, next);
  const { newlines, lastNewline } = newlineStats(body, sep);
  return {
    node,
    body,
    sep,
    srcLength: body.length + sep.length,
    newlines,
    lastNewline,
    map: cachedMap,
  };
}

function blockMap(entry: BlockEntry, format: SourceFormat) {
  if (!entry.map) {
    const map = new SourceMap();
    format.serializeBlock!(entry.node, 0, map);
    entry.map = map;
  }
  return entry.map;
}

type BlockIndex = {
  entries: BlockEntry[];
  /** Cumulative ProseMirror start offset of each block. */
  docStarts: number[];
  /** Cumulative source start offset of each block. */
  srcStarts: number[];
  /** 1-based line number at the start of each block. */
  lineStarts: number[];
  /** Global source offset of the last `\n` strictly before each block, or -1. */
  prevNewlines: number[];
};

function recomputePrefixArrays(index: BlockIndex, from = 0) {
  const { entries, docStarts, srcStarts, lineStarts, prevNewlines } = index;
  const count = entries.length;
  docStarts.length = count;
  srcStarts.length = count;
  lineStarts.length = count;
  prevNewlines.length = count;
  let docPos =
    from > 0 ? docStarts[from - 1]! + entries[from - 1]!.node.nodeSize : 0;
  let srcPos =
    from > 0 ? srcStarts[from - 1]! + entries[from - 1]!.srcLength : 0;
  let line = from > 0 ? lineStarts[from - 1]! + entries[from - 1]!.newlines : 1;
  let lastNl =
    from > 0
      ? entries[from - 1]!.lastNewline >= 0
        ? srcStarts[from - 1]! + entries[from - 1]!.lastNewline
        : prevNewlines[from - 1]!
      : -1;
  for (let i = from; i < count; i++) {
    const entry = entries[i]!;
    docStarts[i] = docPos;
    srcStarts[i] = srcPos;
    lineStarts[i] = line;
    prevNewlines[i] = lastNl;
    docPos += entry.node.nodeSize;
    if (entry.lastNewline >= 0) lastNl = srcPos + entry.lastNewline;
    srcPos += entry.srcLength;
    line += entry.newlines;
  }
}

/** Last index `i` in sorted `starts` with `starts[i] <= target`, clamped to `[0, n - 1]`. */
function findBlockIndex(starts: readonly number[], target: number): number {
  let low = 0;
  let high = starts.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (starts[mid]! <= target) low = mid + 1;
    else high = mid;
  }
  return Math.max(0, low - 1);
}

function blocksToSource(
  index: BlockIndex,
  pos: number,
  bias: -1 | 1,
  format: SourceFormat,
) {
  const { entries, docStarts, srcStarts } = index;
  if (!entries.length) return 0;
  const i = findBlockIndex(docStarts, pos);
  const entry = entries[i]!;
  const docPos = docStarts[i]!;
  const srcPos = srcStarts[i]!;
  if (pos < docPos + entry.node.nodeSize) {
    if (pos === docPos && i > 0 && bias < 0)
      return srcPos - entries[i - 1]!.sep.length;
    return srcPos + blockMap(entry, format).toSource(pos - docPos, bias);
  }
  const last = entries.at(-1)!;
  return srcStarts.at(-1)! + last.srcLength - last.sep.length;
}

function blocksToPosition(
  index: BlockIndex,
  src: number,
  format: SourceFormat,
) {
  const { entries, docStarts, srcStarts } = index;
  if (!entries.length) return 0;
  const i = findBlockIndex(srcStarts, src);
  return (
    docStarts[i]! +
    blockMap(entries[i]!, format).toPosition(src - srcStarts[i]!)
  );
}

function blocksLineColumn(index: BlockIndex, offset: number) {
  const { entries, srcStarts, lineStarts, prevNewlines } = index;
  if (!entries.length) return { line: 1, column: 1 };
  const i = findBlockIndex(srcStarts, offset);
  const entry = entries[i]!;
  const srcPos = srcStarts[i]!;
  let line = lineStarts[i]!;
  let lastNewlineGlobal = prevNewlines[i]!;
  const localOffset = Math.min(Math.max(0, offset - srcPos), entry.srcLength);
  const bodyLimit = Math.min(localOffset, entry.body.length);
  for (
    let at = entry.body.indexOf("\n");
    at >= 0 && at < bodyLimit;
    at = entry.body.indexOf("\n", at + 1)
  ) {
    line++;
    lastNewlineGlobal = srcPos + at;
  }
  if (localOffset > entry.body.length) {
    const sepLimit = localOffset - entry.body.length;
    for (
      let at = entry.sep.indexOf("\n");
      at >= 0 && at < sepLimit;
      at = entry.sep.indexOf("\n", at + 1)
    ) {
      line++;
      lastNewlineGlobal = srcPos + entry.body.length + at;
    }
  }
  return { line, column: offset - lastNewlineGlobal };
}

const markdownFenceLine = /^[ ]{0,3}(?:`{3,}|~{3,})/m;

export class SourceBinding {
  private settle: ReturnType<typeof setTimeout> | undefined;
  private remoteTimer: ReturnType<typeof setTimeout> | undefined;
  private destroyed = false;
  private blocks: BlockIndex | null = null;
  private blocksDoc: ProseMirrorNode | null = null;

  constructor(
    readonly editor: Editor,
    readonly source: SourceText,
    readonly format: SourceFormat,
    private readonly settleMs = 800,
    initialSource?: string,
    private readonly remoteReconcileMs = 120,
  ) {
    source.undoManager?.addTrackedOrigin(this);
    source.text.observe(this.textChanged);
    editor.on("update", this.editorChanged);
    // Skip the redundant mount parse when the editor was just initialized from
    // the exact same source string.
    if (
      initialSource !== undefined &&
      initialSource === source.text.toString()
    ) {
      this.rebuildBlockIndex(this.editor.state.doc);
    } else {
      this.reconcile();
    }
  }

  destroy() {
    this.destroyed = true;
    clearTimeout(this.settle);
    clearTimeout(this.remoteTimer);
    this.remoteTimer = undefined;
    this.source.text.unobserve(this.textChanged);
    this.editor.off("update", this.editorChanged);
    this.source.undoManager?.removeTrackedOrigin(this);
  }

  /** The source offset of an editor position. */
  toSource(pos: number, bias: -1 | 1 = 1) {
    const doc = this.editor.state.doc;
    if (this.blocks && this.blocksDoc === doc)
      return blocksToSource(this.blocks, pos, bias, this.format);
    return this.currentMap().toSource(pos, bias);
  }

  /** The editor position of a source offset. */
  toPosition(offset: number) {
    const doc = this.editor.state.doc;
    if (this.blocks && this.blocksDoc === doc)
      return Math.min(
        blocksToPosition(this.blocks, offset, this.format),
        doc.content.size,
      );
    return Math.min(this.currentMap().toPosition(offset), doc.content.size);
  }

  /** 1-based line and column in the source for an editor position. */
  cursorPosition(pos: number): { line: number; column: number } {
    const offset = this.toSource(pos);
    const doc = this.editor.state.doc;
    if (this.blocks && this.blocksDoc === doc)
      return blocksLineColumn(this.blocks, offset);
    const source = this.source.text.toString();
    let line = 1;
    let lastNewline = -1;
    for (
      let at = source.indexOf("\n");
      at >= 0 && at < offset;
      at = source.indexOf("\n", at + 1)
    ) {
      line++;
      lastNewline = at;
    }
    return { line, column: offset - lastNewline };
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

  private rebuildBlockIndex(doc: ProseMirrorNode) {
    if (!this.format.serializeBlock || !this.format.blockSeparator) {
      this.blocks = null;
      this.blocksDoc = null;
      return;
    }
    const prevByNode = new Map<ProseMirrorNode, BlockEntry>();
    if (this.blocks) {
      for (const entry of this.blocks.entries)
        prevByNode.set(entry.node, entry);
    }
    const count = doc.childCount;
    const next: BlockEntry[] = [];
    let totalLength = 0;
    for (let i = 0; i < count; i++) {
      const node = doc.child(i);
      const following = i + 1 < count ? doc.child(i + 1) : null;
      const prev = prevByNode.get(node);
      const entry = makeBlockEntry(
        node,
        following,
        this.format,
        prev?.body,
        prev?.map,
      );
      next.push(entry);
      totalLength += entry.srcLength;
    }
    if (totalLength === this.source.text.length) {
      const index: BlockIndex = {
        entries: next,
        docStarts: [],
        srcStarts: [],
        lineStarts: [],
        prevNewlines: [],
      };
      recomputePrefixArrays(index, 0);
      this.blocks = index;
      this.blocksDoc = doc;
    } else {
      this.blocks = null;
      this.blocksDoc = null;
    }
  }

  private textChanged = (_event: Y.YTextEvent, transaction: Y.Transaction) => {
    if (transaction.origin === this || this.destroyed) return;
    clearTimeout(this.settle);
    if (!transaction.local && this.remoteReconcileMs > 0) {
      // Coalesce bursts of remote peer keystrokes so Visual Editor doesn't run
      // a full synchronous parse on every remote character.
      this.blocks = null;
      this.blocksDoc = null;
      clearTimeout(this.remoteTimer);
      this.remoteTimer = setTimeout(() => {
        this.remoteTimer = undefined;
        this.reconcile();
      }, this.remoteReconcileMs);
      return;
    }
    clearTimeout(this.remoteTimer);
    this.remoteTimer = undefined;
    this.reconcile();
  };

  private editorChanged = ({ transaction }: { transaction: Transaction }) => {
    if (this.destroyed || transaction.getMeta(sourceSyncMeta)) return;
    const nextDoc = this.editor.state.doc;
    if (
      this.blocks &&
      this.format.serializeBlock &&
      this.format.blockSeparator
    ) {
      this.syncIncremental(nextDoc);
      if (this.format.reparseLocalBlocks) {
        clearTimeout(this.settle);
        this.settle = setTimeout(
          () => this.reconcileDirtyBlocks(),
          this.settleMs,
        );
      }
      return;
    }
    const { doc, text } = this.source;
    const next = this.format.serialize(nextDoc);
    const current = text.toString();
    if (next !== current) {
      const changes = textChanges(current, next);
      doc.transact(() => applyTextChanges(text, changes), this);
    }
    if (this.format.reparseLocalBlocks) {
      clearTimeout(this.settle);
      this.settle = setTimeout(() => this.reconcile(), this.settleMs);
    }
  };

  private syncIncremental(nextDoc: ProseMirrorNode) {
    const index = this.blocks!;
    const blocks = index.entries;
    const prevCount = blocks.length;
    const nextCount = nextDoc.childCount;
    const minCount = Math.min(prevCount, nextCount);
    let start = 0;
    while (start < minCount && blocks[start]!.node === nextDoc.child(start))
      start++;
    let endPrev = prevCount;
    let endNext = nextCount;
    while (
      endPrev > start &&
      endNext > start &&
      blocks[endPrev - 1]!.node === nextDoc.child(endNext - 1)
    ) {
      endPrev--;
      endNext--;
    }
    if (start === endPrev && start === endNext) {
      this.blocksDoc = nextDoc;
      return;
    }
    let dirtyStart = start;
    if (start > 0) {
      const prevEntry = blocks[start - 1]!;
      const nextSibling = start < nextCount ? nextDoc.child(start) : null;
      const nextSep = this.format.blockSeparator!(prevEntry.node, nextSibling);
      if (nextSep !== prevEntry.sep) dirtyStart = start - 1;
    }
    const srcStart =
      dirtyStart < index.srcStarts.length
        ? index.srcStarts[dirtyStart]!
        : blocks.length > 0
          ? index.srcStarts.at(-1)! + blocks.at(-1)!.srcLength
          : 0;

    let oldSlice = "";
    for (let i = dirtyStart; i < endPrev; i++) {
      const entry = blocks[i]!;
      oldSlice += entry.body + entry.sep;
    }

    const added: BlockEntry[] = [];
    let newSlice = "";
    for (let i = dirtyStart; i < endNext; i++) {
      const node = nextDoc.child(i);
      const nextSibling = i + 1 < nextCount ? nextDoc.child(i + 1) : null;
      const reuse =
        i === dirtyStart && dirtyStart < start ? blocks[i] : undefined;
      const entry = makeBlockEntry(
        node,
        nextSibling,
        this.format,
        reuse?.body,
        reuse?.map,
      );
      if (!reuse) entry.dirty = true;
      added.push(entry);
      newSlice += entry.body + entry.sep;
    }

    if (oldSlice !== newSlice) {
      const changes = textChanges(oldSlice, newSlice);
      for (const change of changes) {
        change.from += srcStart;
        change.to += srcStart;
      }
      this.source.doc.transact(
        () => applyTextChanges(this.source.text, changes),
        this,
      );
    }

    blocks.splice(dirtyStart, endPrev - dirtyStart, ...added);
    recomputePrefixArrays(index, dirtyStart);
    this.blocksDoc = nextDoc;
  }

  /** Re-parses only locally modified blocks once typing pauses. */
  private reconcileDirtyBlocks() {
    if (this.destroyed || this.editor.isDestroyed) return;
    const view = this.editor.view;
    if (view.composing) {
      clearTimeout(this.settle);
      this.settle = setTimeout(() => this.reconcileDirtyBlocks(), 300);
      return;
    }
    const blockIndex = this.blocks;
    if (!blockIndex || this.blocksDoc !== this.editor.state.doc) {
      this.reconcile();
      return;
    }
    const blocks = blockIndex.entries;
    const runs: { start: number; end: number }[] = [];
    let index = 0;
    while (index < blocks.length) {
      if (!blocks[index]!.dirty) {
        index++;
        continue;
      }
      const start = index;
      while (index < blocks.length && blocks[index]!.dirty) index++;
      runs.push({ start, end: index });
    }
    if (!runs.length) return;

    for (const run of runs) {
      for (let j = run.start; j < run.end; j++) blocks[j]!.dirty = false;
    }
    for (const run of runs) {
      for (let j = run.start; j < run.end; j++) {
        if (markdownFenceLine.test(blocks[j]!.body)) {
          this.reconcile();
          return;
        }
      }
    }

    const state = this.editor.state;
    const kept = cursorParagraph(state);
    const docStarts = blockIndex.docStarts;

    const tr = state.tr;
    let changed = false;
    for (let r = runs.length - 1; r >= 0; r--) {
      const { start, end } = runs[r]!;
      let sliceSource = "";
      for (let j = start; j < end; j++)
        sliceSource += blocks[j]!.body + blocks[j]!.sep;
      const from = docStarts[start]!;
      const to = docStarts[end - 1]! + blocks[end - 1]!.node.nodeSize;
      if (!sliceSource && kept && kept.pos >= from && kept.pos < to) continue;
      const parsed = this.format.parse(sliceSource, this.editor.schema);
      const oldFrag = Fragment.from(
        blocks.slice(start, end).map((entry) => entry.node),
      );
      const diffStart = oldFrag.findDiffStart(parsed.content);
      if (diffStart === null) continue;
      const ends = oldFrag.findDiffEnd(parsed.content);
      let endA = ends?.a ?? oldFrag.size;
      let endB = ends?.b ?? parsed.content.size;
      const overlap = diffStart - Math.min(endA, endB);
      if (overlap > 0) {
        endA += overlap;
        endB += overlap;
      }
      try {
        tr.replace(
          from + diffStart,
          from + endA,
          parsed.slice(diffStart, endB),
        );
      } catch {
        tr.replaceWith(from, to, parsed.content);
      }
      changed = true;
    }

    if (changed) {
      tr.setMeta(sourceSyncMeta, true).setMeta("addToHistory", false);
      view.dispatch(tr);
      this.rebuildBlockIndex(this.editor.state.doc);
    }
  }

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
    this.rebuildBlockIndex(this.editor.state.doc);
  }
}
