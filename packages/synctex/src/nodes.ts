// Node kinds, stored as one byte each.
export const enum Kind {
  VBox = 1,
  HBox,
  VoidVBox,
  VoidHBox,
  Kern,
  Glue,
  Math,
  Rule,
  Boundary,
  /** Added at both ends of every horizontal box, as the reference parser does. */
  BoxBoundary,
}

export const isBox = (kind: number) => kind <= Kind.VoidHBox;
// Kinds with a size of their own, kept in the box columns.
const sized = (kind: number) => kind <= Kind.VoidHBox || kind === Kind.Rule;

/**
 * Every node of every page, in document order, as columns of integers in
 * scaled points. A box's descendants follow it, up to `end(box)`.
 *
 * Most nodes are points (glyph positions, glue, kerns), so the columns every
 * node needs are separate from the ones only boxes and rules need, which a
 * node reaches through `slot`. For horizontal boxes, `h`, `width`, `height`
 * and `depth` are the visible size: grown to hold everything inside, as some
 * boxes have no size but still contain text. `boxWidth`, `boxHeight` and
 * `boxDepth` keep a box's own size, which the nodes inside it are measured
 * against.
 */
export class Nodes {
  count = 0;
  kind: Uint8Array;
  /** 1 for nodes that line searches skip. */
  hidden: Uint8Array;
  /** The input's file id, or -1 for inputs the caller doesn't know. */
  file: Int32Array;
  line: Int32Array;
  h: Int32Array;
  v: Int32Array;
  width: Int32Array;
  parent: Int32Array;
  slot: Int32Array;

  boxes = 0;
  #end: Int32Array;
  #height: Int32Array;
  #depth: Int32Array;
  #boxWidth: Int32Array;
  #boxHeight: Int32Array;
  #boxDepth: Int32Array;
  /** For horizontal boxes, the weighted mean line of what they hold. */
  #mean: Int32Array;
  #weight: Int32Array;

  constructor(capacity: number, boxCapacity: number) {
    this.kind = new Uint8Array(capacity);
    this.hidden = new Uint8Array(capacity);
    this.file = new Int32Array(capacity);
    this.line = new Int32Array(capacity);
    this.h = new Int32Array(capacity);
    this.v = new Int32Array(capacity);
    this.width = new Int32Array(capacity);
    this.parent = new Int32Array(capacity);
    this.slot = new Int32Array(capacity);
    this.#end = new Int32Array(boxCapacity);
    this.#height = new Int32Array(boxCapacity);
    this.#depth = new Int32Array(boxCapacity);
    this.#boxWidth = new Int32Array(boxCapacity);
    this.#boxHeight = new Int32Array(boxCapacity);
    this.#boxDepth = new Int32Array(boxCapacity);
    this.#mean = new Int32Array(boxCapacity);
    this.#weight = new Int32Array(boxCapacity);
  }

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
    if (this.count === this.kind.length) this.#grow(this.count * 2);
    const i = this.count++;
    this.kind[i] = kind;
    this.file[i] = file;
    this.line[i] = line;
    this.h[i] = h;
    this.v[i] = v;
    this.width[i] = width;
    this.parent[i] = parent;
    if (!sized(kind)) {
      this.slot[i] = -1;
      return i;
    }
    if (this.boxes === this.#end.length) this.#growBoxes(this.boxes * 2);
    const s = (this.slot[i] = this.boxes++);
    this.#end[s] = i + 1;
    this.#height[s] = this.#boxHeight[s] = height;
    this.#depth[s] = this.#boxDepth[s] = depth;
    this.#boxWidth[s] = width;
    return i;
  }

  /** The index after the node's last descendant. */
  end(i: number) {
    const s = this.slot[i]!;
    return s < 0 ? i + 1 : this.#end[s]!;
  }
  height(i: number) {
    const s = this.slot[i]!;
    return s < 0 ? 0 : this.#height[s]!;
  }
  depth(i: number) {
    const s = this.slot[i]!;
    return s < 0 ? 0 : this.#depth[s]!;
  }
  boxWidth(i: number) {
    const s = this.slot[i]!;
    return s < 0 ? 0 : this.#boxWidth[s]!;
  }
  boxHeight(i: number) {
    const s = this.slot[i]!;
    return s < 0 ? 0 : this.#boxHeight[s]!;
  }
  boxDepth(i: number) {
    const s = this.slot[i]!;
    return s < 0 ? 0 : this.#boxDepth[s]!;
  }
  mean(i: number) {
    return this.kind[i] === Kind.HBox
      ? this.#mean[this.slot[i]!]!
      : this.line[i]!;
  }
  weight(i: number) {
    const s = this.slot[i]!;
    return s < 0 ? 0 : this.#weight[s]!;
  }

  // Box columns: only for nodes with a slot.
  setEnd(i: number, end: number) {
    this.#end[this.slot[i]!] = end;
  }
  setHeight(i: number, height: number) {
    this.#height[this.slot[i]!] = height;
  }
  setDepth(i: number, depth: number) {
    this.#depth[this.slot[i]!] = depth;
  }
  setMean(i: number, mean: number, weight: number) {
    this.#mean[this.slot[i]!] = mean;
    this.#weight[this.slot[i]!] = weight;
  }

  /** Drops spare capacity and what only parsing needs. */
  trim() {
    this.#grow(this.count);
    this.#growBoxes(this.boxes);
    this.#weight = new Int32Array(0);
  }

  #grow(capacity: number) {
    const resize = <T extends Uint8Array | Int32Array>(column: T): T => {
      const next = new (column.constructor as new (n: number) => T)(capacity);
      next.set(column.subarray(0, Math.min(this.count, capacity)) as never);
      return next;
    };
    this.kind = resize(this.kind);
    this.hidden = resize(this.hidden);
    this.file = resize(this.file);
    this.line = resize(this.line);
    this.h = resize(this.h);
    this.v = resize(this.v);
    this.width = resize(this.width);
    this.parent = resize(this.parent);
    this.slot = resize(this.slot);
  }

  #growBoxes(capacity: number) {
    const resize = (column: Int32Array) => {
      const next = new Int32Array(capacity);
      next.set(column.subarray(0, Math.min(this.boxes, capacity)));
      return next;
    };
    this.#end = resize(this.#end);
    this.#height = resize(this.#height);
    this.#depth = resize(this.#depth);
    this.#boxWidth = resize(this.#boxWidth);
    this.#boxHeight = resize(this.#boxHeight);
    this.#boxDepth = resize(this.#boxDepth);
    this.#mean = resize(this.#mean);
    this.#weight = resize(this.#weight);
  }
}
