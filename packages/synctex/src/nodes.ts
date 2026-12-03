import type { Bits } from "./columns.js";
import { BitsBuilder, Chunked, MASK } from "./columns.js";

// Node kinds, stored as one byte each, in the order of the columns they
// need: boxes and rules keep a size, kerns a width, the rest only a point.
export const enum Kind {
  VBox = 1,
  HBox,
  VoidVBox,
  VoidHBox,
  Rule,
  Kern,
  Glue,
  Math,
  Boundary,
  /** Added at both ends of every horizontal box, as the reference parser does. */
  BoxBoundary,
}

export const isBox = (kind: number) => kind <= Kind.VoidHBox;
// Kinds with a size of their own.
const sized = (kind: number) => kind <= Kind.Rule;
// Kinds with a width.
const wide = (kind: number) => kind <= Kind.Kern;

// A parent this many nodes back or more is kept in a map.
const NEAR = 1 << 16;

/**
 * Every node of every page, in document order, in scaled points. A box's
 * descendants follow it, up to `end(box)`.
 *
 * Kept compact for large documents, at about 5 to 9 bytes a node. Most nodes
 * are points (glyph positions, kerns, glue), so only boxes and rules keep a
 * size and only they and kerns a width, each in a column with one row per
 * such node. Consecutive nodes mostly share a source line and a baseline, so
 * those columns keep one row per change. `Bits` finds a node's row in either
 * case. Searches read whole pages, which `page` decodes into flat columns.
 *
 * For horizontal boxes, `h`, `width`, `height` and `depth` are the visible
 * size: grown to hold everything inside, as some boxes have no size but still
 * contain text. `boxWidth`, `boxHeight` and `boxDepth` keep a box's own size,
 * which the nodes inside it are measured against.
 */
export class Nodes {
  readonly count: number;
  readonly #kind: Uint8Array;
  // One bit per node, set for nodes that line searches skip.
  readonly #hidden: Int32Array;
  readonly #h: Int32Array;
  // How many nodes back the parent is, or 0 when it is in #far.
  readonly #parent: Uint16Array;
  readonly #far: Map<number, number>;
  // One row per run of nodes with the same file and line.
  readonly #runs: Bits;
  readonly #file: Int32Array;
  readonly #line: Int32Array;
  // One row per run of nodes with the same v.
  readonly #vRuns: Bits;
  readonly #v: Int32Array;
  // One row per node with a width.
  readonly #wide: Bits;
  readonly #width: Int32Array;
  // One row per node with a size.
  readonly #sized: Bits;
  readonly #end: Int32Array;
  readonly #height: Int32Array;
  readonly #depth: Int32Array;
  readonly #boxWidth: Int32Array;
  readonly #boxHeight: Int32Array;
  readonly #boxDepth: Int32Array;
  /** For horizontal boxes, the weighted mean line of what they hold. */
  readonly #mean: Int32Array;

  /** @internal */
  constructor(columns: {
    count: number;
    kind: Uint8Array;
    hidden: Int32Array;
    h: Int32Array;
    parent: Uint16Array;
    far: Map<number, number>;
    runs: Bits;
    file: Int32Array;
    line: Int32Array;
    vRuns: Bits;
    v: Int32Array;
    wide: Bits;
    width: Int32Array;
    sized: Bits;
    end: Int32Array;
    height: Int32Array;
    depth: Int32Array;
    boxWidth: Int32Array;
    boxHeight: Int32Array;
    boxDepth: Int32Array;
    mean: Int32Array;
  }) {
    this.count = columns.count;
    this.#kind = columns.kind;
    this.#hidden = columns.hidden;
    this.#h = columns.h;
    this.#parent = columns.parent;
    this.#far = columns.far;
    this.#runs = columns.runs;
    this.#file = columns.file;
    this.#line = columns.line;
    this.#vRuns = columns.vRuns;
    this.#v = columns.v;
    this.#wide = columns.wide;
    this.#width = columns.width;
    this.#sized = columns.sized;
    this.#end = columns.end;
    this.#height = columns.height;
    this.#depth = columns.depth;
    this.#boxWidth = columns.boxWidth;
    this.#boxHeight = columns.boxHeight;
    this.#boxDepth = columns.boxDepth;
    this.#mean = columns.mean;
  }

  kind(i: number) {
    return this.#kind[i]!;
  }
  /** True for nodes that line searches skip. */
  hidden(i: number) {
    return ((this.#hidden[i >>> 5]! >>> (i & 31)) & 1) === 1;
  }
  /** True for the first node of a run of nodes with the same file and line. */
  runStart(i: number) {
    return this.#runs.has(i);
  }
  /** The same, 32 nodes to a word. */
  get runWords(): Int32Array {
    return this.#runs.words;
  }
  /** Each run's file id, or -1 for inputs the caller doesn't know. */
  get runFiles(): Int32Array {
    return this.#file;
  }
  /** Each run's line. */
  get runLines(): Int32Array {
    return this.#line;
  }
  /** The enclosing box, or -1. */
  parent(i: number) {
    const back = this.#parent[i]!;
    return back ? i - back : this.#far.get(i)!;
  }
  /** The index after the node's last descendant. */
  end(i: number) {
    return sized(this.#kind[i]!) ? this.#end[this.#sized.before(i)]! : i + 1;
  }

  /**
   * Decodes the nodes from start to end, usually a page, into flat columns
   * for searching, in one pass. Reuses `spare`'s memory when it is large
   * enough.
   */
  page(start: number, end: number, spare?: Page): Page {
    const count = end - start;
    const p = spare && spare.capacity >= count ? spare : new Page(count);
    p.start = start;
    p.count = count;
    p.kind = this.#kind.subarray(start, end);
    p.h = this.#h.subarray(start, end);
    p.hboxes = null;
    const { kind, file, line, v, width, parent, end: ends } = p;
    const { height, depth, boxWidth, boxHeight, boxDepth, mean } = p;
    // Everything the loop reads, in locals.
    const runWords = this.#runs.words;
    const vWords = this.#vRuns.words;
    const runFiles = this.#file;
    const runLines = this.#line;
    const vs = this.#v;
    const parents = this.#parent;
    const far = this.#far;
    const widths = this.#width;
    const boxEnds = this.#end;
    const heights = this.#height;
    const depths = this.#depth;
    const boxWidths = this.#boxWidth;
    const boxHeights = this.#boxHeight;
    const boxDepths = this.#boxDepth;
    const means = this.#mean;
    let run = this.#runs.last(start);
    let vRun = this.#vRuns.last(start);
    let w = this.#wide.before(start);
    let s = this.#sized.before(start);
    for (let j = 0, i = start; j < count; j++, i++) {
      if (j) {
        const word = i >>> 5;
        const bit = i & 31;
        run += (runWords[word]! >>> bit) & 1;
        vRun += (vWords[word]! >>> bit) & 1;
      }
      file[j] = runFiles[run]!;
      line[j] = runLines[run]!;
      v[j] = vs[vRun]!;
      const back = parents[i]!;
      if (back) parent[j] = j - back;
      else {
        const up = far.get(i)!;
        parent[j] = up < 0 ? -1 : up - start;
      }
      const k = kind[j]!;
      // The columns below are only read for the nodes that have them, so
      // other nodes keep whatever the memory held.
      if (k <= Kind.Kern) {
        width[j] = widths[w++]!;
        if (k <= Kind.Rule) {
          ends[j] = boxEnds[s]! - start;
          height[j] = heights[s]!;
          depth[j] = depths[s]!;
          boxWidth[j] = boxWidths[s]!;
          boxHeight[j] = boxHeights[s]!;
          boxDepth[j] = boxDepths[s]!;
          mean[j] = means[s]!;
          s++;
          continue;
        }
      }
      ends[j] = j + 1;
    }
    return p;
  }
}

/**
 * The nodes of a page, decoded into one flat column each and numbered from
 * 0, up to `count`. `parent` is -1 for the page's top boxes. `width` is
 * only set for nodes with a width, and `height`, `depth`, `boxWidth`,
 * `boxHeight`, `boxDepth` and `mean` for nodes with a size; `mean` only
 * means something for horizontal boxes.
 */
export class Page {
  /** The first node's index in `Nodes`. */
  start = 0;
  count = 0;
  kind: Uint8Array = new Uint8Array(0);
  h: Int32Array = new Int32Array(0);
  /** The horizontal boxes in the order the reference lists them, once known. */
  hboxes: Int32Array | null = null;
  readonly file: Int32Array;
  readonly line: Int32Array;
  readonly v: Int32Array;
  readonly width: Int32Array;
  readonly parent: Int32Array;
  readonly end: Int32Array;
  readonly height: Int32Array;
  readonly depth: Int32Array;
  readonly boxWidth: Int32Array;
  readonly boxHeight: Int32Array;
  readonly boxDepth: Int32Array;
  readonly mean: Int32Array;

  constructor(readonly capacity: number) {
    // One allocation for every column.
    const buffer = new ArrayBuffer(capacity * 4 * 12);
    const column = (k: number) =>
      new Int32Array(buffer, capacity * 4 * k, capacity);
    this.file = column(0);
    this.line = column(1);
    this.v = column(2);
    this.width = column(3);
    this.parent = column(4);
    this.end = column(5);
    this.height = column(6);
    this.depth = column(7);
    this.boxWidth = column(8);
    this.boxHeight = column(9);
    this.boxDepth = column(10);
    this.mean = column(11);
  }
}

/**
 * Builds `Nodes` one node at a time. While parsing, the columns are chunked,
 * and lines and files stay editable until `seal` runs past them; `finish`
 * packs them.
 */
export class NodesBuilder {
  count = 0;
  /** The row of the last node added among nodes with a size, or -1. */
  slot = -1;
  /** The row of the last node added among nodes with a width, or -1. */
  wideSlot = -1;
  // Columns with a row per node, grown together.
  readonly #kind = new Chunked(Uint8Array);
  readonly #file = new Chunked(Int32Array);
  readonly #line = new Chunked(Int32Array);
  readonly #h = new Chunked(Int32Array);
  readonly #parent = new Chunked(Uint16Array);
  readonly #far = new Map<number, number>();
  #kinds: Uint8Array = new Uint8Array(0);
  #files: Int32Array = new Int32Array(0);
  #lines: Int32Array = new Int32Array(0);
  #hs: Int32Array = new Int32Array(0);
  #parents: Uint16Array = new Uint16Array(0);
  // Lines and files before #sealed are in runs: one row per run of nodes
  // with the same file and line.
  #sealed = 0;
  readonly #runs = new BitsBuilder();
  readonly #runFiles = new Chunked(Int32Array);
  readonly #runLines = new Chunked(Int32Array);
  #lastFile = 0;
  #lastLine = 0;
  readonly #hidden = new Chunked(Int32Array);
  readonly #vRuns = new BitsBuilder();
  readonly #v = new Chunked(Int32Array);
  #lastV = 0;
  readonly #wide = new BitsBuilder();
  readonly #width = new Chunked(Int32Array);
  readonly #sized = new BitsBuilder();
  readonly #end = new Chunked(Int32Array);
  readonly #height = new Chunked(Int32Array);
  readonly #depth = new Chunked(Int32Array);
  readonly #boxWidth = new Chunked(Int32Array);
  readonly #boxHeight = new Chunked(Int32Array);
  readonly #boxDepth = new Chunked(Int32Array);
  readonly #mean = new Chunked(Int32Array);

  add(
    kind: Kind,
    parent: number,
    file: number,
    line: number,
    h: number,
    v: number,
    width: number,
    height: number,
    depth: number,
  ) {
    const i = this.count++;
    const j = i & MASK;
    if (j === 0) {
      this.#kinds = this.#kind.grow() as Uint8Array;
      this.#files = this.#file.grow() as Int32Array;
      this.#lines = this.#line.grow() as Int32Array;
      this.#hs = this.#h.grow() as Int32Array;
      this.#parents = this.#parent.grow() as Uint16Array;
    }
    this.#kinds[j] = kind;
    this.#files[j] = file;
    this.#lines[j] = line;
    this.#hs[j] = h;
    // How many nodes back the parent is, or 0 when it is in #far.
    if (parent >= 0 && i - parent < NEAR) this.#parents[j] = i - parent;
    else this.#far.set(i, parent);
    if ((i & 31) === 0) this.#hidden.push(0);
    const changed = i === 0 || v !== this.#lastV;
    this.#vRuns.push(changed);
    if (changed) this.#v.push((this.#lastV = v));
    const hasWidth = wide(kind);
    this.#wide.push(hasWidth);
    if (hasWidth) {
      this.wideSlot = this.#width.length;
      this.#width.push(width);
    } else this.wideSlot = -1;
    const hasSize = sized(kind);
    this.#sized.push(hasSize);
    if (hasSize) {
      this.slot = this.#end.length;
      this.#end.push(i + 1);
      this.#height.push(height);
      this.#boxHeight.push(height);
      this.#depth.push(depth);
      this.#boxDepth.push(depth);
      this.#boxWidth.push(width);
      this.#mean.push(0);
    } else this.slot = -1;
    return i;
  }

  /**
   * Sets what a box only knows when it closes: its visible size, the index
   * after its last descendant, and its mean line.
   */
  closeBox(
    box: number,
    slot: number,
    wideSlot: number,
    h: number,
    width: number,
    height: number,
    depth: number,
    mean: number,
  ) {
    this.#h.set(box, h);
    this.#width.set(wideSlot, width);
    this.#end.set(slot, this.count);
    this.#height.set(slot, height);
    this.#depth.set(slot, depth);
    this.#mean.set(slot, mean);
  }

  hide(i: number) {
    const word = i >>> 5;
    this.#hidden.set(word, this.#hidden.get(word) | (1 << (i & 31)));
  }
  file(i: number) {
    return this.#file.get(i);
  }
  line(i: number) {
    return this.#line.get(i);
  }
  setLine(i: number, line: number) {
    this.#line.set(i, line);
  }
  setFileLine(i: number, file: number, line: number) {
    this.#file.set(i, file);
    this.#line.set(i, line);
  }
  /** Gives a node the file and line of another. */
  copyLine(i: number, from: number) {
    this.setFileLine(i, this.#file.get(from), this.#line.get(from));
  }

  /**
   * Moves the lines and files of the nodes before `end`, which no longer
   * change, into runs, and frees their columns.
   */
  seal(end: number) {
    const files = this.#file;
    const lines = this.#line;
    for (let i = this.#sealed; i < end; i++) {
      const file = files.get(i);
      const line = lines.get(i);
      const start =
        i === 0 || file !== this.#lastFile || line !== this.#lastLine;
      this.#runs.push(start);
      if (start) {
        this.#runFiles.push((this.#lastFile = file));
        this.#runLines.push((this.#lastLine = line));
      }
    }
    if (end > this.#sealed) {
      this.#sealed = end;
      files.dropBefore(end);
      lines.dropBefore(end);
    }
  }
  setH(i: number, h: number) {
    this.#h.set(i, h);
  }

  /** Packs the columns, one at a time to keep the peak low. */
  finish(): Nodes {
    const count = this.count;
    this.seal(count);
    for (const column of [this.#kind, this.#h, this.#parent])
      column.length = count;
    return new Nodes({
      count,
      kind: this.#kind.pack(Uint8Array),
      hidden: this.#hidden.pack(Int32Array),
      h: this.#h.pack(Int32Array),
      parent: this.#parent.pack(Uint16Array),
      far: this.#far,
      runs: this.#runs.pack(),
      file: this.#runFiles.pack(Int32Array),
      line: this.#runLines.pack(Int32Array),
      vRuns: this.#vRuns.pack(),
      v: this.#v.pack(Int32Array),
      wide: this.#wide.pack(),
      width: this.#width.pack(Int32Array),
      sized: this.#sized.pack(),
      end: this.#end.pack(Int32Array),
      height: this.#height.pack(Int32Array),
      depth: this.#depth.pack(Int32Array),
      boxWidth: this.#boxWidth.pack(Int32Array),
      boxHeight: this.#boxHeight.pack(Int32Array),
      boxDepth: this.#boxDepth.pack(Int32Array),
      mean: this.#mean.pack(Int32Array),
    });
  }
}
