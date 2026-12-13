import { Kind, NodesBuilder } from "./nodes.js";
import { SyncTex } from "./synctex.js";

export type SyncTexOptions = {
  /**
   * Maps an input path, as TeX recorded it, to your own name for the file, or
   * returns `undefined` for files you don't know, such as installed packages
   * and classes. Searches never return those files. Without it, every input
   * keeps its recorded path.
   */
  resolveInput?: (path: string) => string | undefined;
  /**
   * Stops reading after this many uncompressed bytes. By default there is no
   * limit.
   */
  maxBytes?: number;
  /**
   * Stops reading after this many nodes. A node takes about 12 bytes. By
   * default there is no limit.
   */
  maxNodes?: number;
};

export class SyncTexError extends Error {
  override name = "SyncTexError";
}

const NL = 0x0a;
const CR = 0x0d;
const COLON = 0x3a;
const COMMA = 0x2c;
const MINUS = 0x2d;
const EQUALS = 0x3d;
const SPACE = 0x20;
const MAX_LINE = 1 << 16;
const INT32_MAX = 2 ** 31 - 1;

const ascii = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
const VERSION = ascii("SyncTeX Version:");
const INPUT = ascii("Input:");
const UNIT = ascii("Unit:");
const MAGNIFICATION = ascii("Magnification:");
const X_OFFSET = ascii("X Offset:");
const Y_OFFSET = ascii("Y Offset:");
const CONTENT = ascii("Content:");
const POSTAMBLE = ascii("Postamble:");
const POST_SCRIPTUM = ascii("Post scriptum:");

const enum Section {
  Preamble,
  Content,
  Postamble,
  PostScriptum,
}

// A record's first byte to the kind of node it adds, or 0.
const kinds = new Uint8Array(256);
kinds[0x5b /* [ */] = Kind.VBox;
kinds[0x28 /* ( */] = Kind.HBox;
kinds[0x76 /* v */] = Kind.VoidVBox;
kinds[0x68 /* h */] = Kind.VoidHBox;
kinds[0x6b /* k */] = Kind.Kern;
kinds[0x67 /* g */] = Kind.Glue;
kinds[0x24 /* $ */] = Kind.Math;
kinds[0x72 /* r */] = Kind.Rule;
kinds[0x78 /* x */] = Kind.Boundary;

/**
 * Reads SyncTeX v1 records as they arrive, one chunk of uncompressed bytes at
 * a time, into a tree of nodes stored as compact integer columns. It builds the same
 * tree as the reference parser, including its box boundaries and visible box
 * sizes, so searches can follow the reference's rules:
 * https://github.com/jlaurens/synctex/blob/main/synctex_parser.c
 */
export class SyncTexParser {
  private readonly resolveInput: SyncTexOptions["resolveInput"];
  private readonly maxBytes: number;
  private readonly maxNodes: number;
  private readonly decoder = new TextDecoder();

  private carry: Uint8Array | null = null;
  private bytes = 0;
  private section = Section.Preamble;
  private started = false;

  private unit = 1;
  private magnification = 1000;
  private offsetX = 0;
  private offsetY = 0;

  // Input tag → file id, or -1 for inputs the caller doesn't know.
  private readonly files = new Map<number, number>();
  private readonly names: string[] = [];
  private readonly ids = new Map<string, number>();

  private readonly nodes = new NodesBuilder();
  private readonly pages: number[] = [];
  private readonly pageStarts: number[] = [];
  private page = 0;
  private form = 0;
  private lastV = 0;
  // Open boxes, innermost last: the first `depth` entries. Closed entries
  // are kept for reuse.
  private readonly stack: OpenBox[] = [];
  private depth = 0;
  // The `x` nodes at the start of open boxes, waiting for the line of the
  // next node of another kind: their own line is often wrong. Each open box's
  // start in `waiting` is its `waitingFrom`.
  private readonly waiting: number[] = [];
  // A box ending with a kern then a glue (as a paragraph's last line ends
  // with \parfillskip) gives both the line of the node before them.
  private lastKern = -1;
  private lastGlue = -1;
  private beforeKern = -1;

  // Cursor of the record being scanned.
  private at = 0;

  constructor(options: SyncTexOptions = {}) {
    this.resolveInput = options.resolveInput;
    this.maxBytes = options.maxBytes ?? Infinity;
    this.maxNodes = options.maxNodes ?? Infinity;
  }

  push(chunk: Uint8Array) {
    this.bytes += chunk.byteLength;
    if (this.bytes > this.maxBytes)
      throw new SyncTexError("SyncTeX file is too large");
    let start = 0;
    if (this.carry) {
      const end = chunk.indexOf(NL);
      const tail = end === -1 ? chunk : chunk.subarray(0, end);
      const joined = new Uint8Array(this.carry.byteLength + tail.byteLength);
      joined.set(this.carry);
      joined.set(tail, this.carry.byteLength);
      if (end === -1) {
        this.keep(joined);
        return;
      }
      this.carry = null;
      this.record(joined, 0, joined.byteLength);
      start = end + 1;
    }
    for (;;) {
      const end = chunk.indexOf(NL, start);
      if (end === -1) break;
      this.record(chunk, start, end);
      start = end + 1;
    }
    if (start < chunk.byteLength) this.keep(chunk.slice(start));
  }

  finish(): SyncTex {
    if (this.carry) {
      const last = this.carry;
      this.carry = null;
      this.record(last, 0, last.byteLength);
    }
    if (!this.started) throw new SyncTexError("Not a SyncTeX file");
    if (this.section < Section.Postamble)
      throw new SyncTexError("SyncTeX file is incomplete");
    if (this.unit <= 0 || this.magnification <= 0)
      throw new SyncTexError("Unsupported SyncTeX transformation");
    const nodes = this.nodes.finish();
    const scale = 65781.76; // Scaled points per PDF point.
    return new SyncTex({
      names: this.names,
      pages: this.pages,
      pageStarts: [...this.pageStarts, nodes.count],
      unit: (this.unit * this.magnification) / 1000 / scale,
      offsetX: (this.offsetX * this.unit) / scale,
      offsetY: (this.offsetY * this.unit) / scale,
      bound: Math.trunc(1_500_000 / (this.magnification / 1000)),
      nodes,
    });
  }

  private keep(partial: Uint8Array) {
    if (partial.byteLength > MAX_LINE)
      throw new SyncTexError("SyncTeX record is too long");
    this.carry = partial;
  }

  private record(bytes: Uint8Array, start: number, end: number) {
    if (end > start && bytes[end - 1] === CR) end--;
    if (end === start) return;
    if (!this.started) {
      this.at = start + VERSION.length;
      if (
        !startsWith(bytes, start, end, VERSION) ||
        this.int(bytes, end) !== 1 ||
        this.at !== end
      )
        throw new SyncTexError("Not a SyncTeX v1 file");
      this.started = true;
      return;
    }
    const first = bytes[start]!;
    if (first === 0x49 /* I */ && startsWith(bytes, start, end, INPUT)) {
      this.input(bytes, start + INPUT.length, end);
      return;
    }
    switch (this.section) {
      case Section.Preamble:
        this.preamble(bytes, start, end);
        return;
      case Section.Postamble:
        if (startsWith(bytes, start, end, POST_SCRIPTUM))
          this.section = Section.PostScriptum;
        return;
      case Section.PostScriptum:
        // A post scriptum may move or scale every position. TeX engines
        // don't write one; refuse rather than misplace every box.
        if (
          startsWith(bytes, start, end, MAGNIFICATION) ||
          startsWith(bytes, start, end, X_OFFSET) ||
          startsWith(bytes, start, end, Y_OFFSET)
        )
          throw new SyncTexError("Unsupported SyncTeX transformation");
        return;
    }
    switch (first) {
      case 0x7b /* { */: {
        this.at = start + 1;
        const page = this.int(bytes, end);
        if (!(page > 0)) throw new SyncTexError("Invalid SyncTeX page");
        this.closeAll();
        this.page = page;
        this.pages.push(page);
        this.pageStarts.push(this.nodes.count);
        return;
      }
      case 0x7d /* } */:
        this.closeAll();
        this.page = 0;
        return;
      // Form contents are placed wherever a form reference (`f`) draws
      // them; they are left out, which only leaves them out of searches.
      case 0x3c /* < */:
        this.form++;
        return;
      case 0x3e /* > */:
        if (this.form) this.form--;
        return;
      case 0x50 /* P */:
        if (startsWith(bytes, start, end, POSTAMBLE)) {
          this.closeAll();
          this.section = Section.Postamble;
          this.page = 0;
        }
        return;
    }
    if (!this.page || this.form) return;
    if (first === 0x5d /* ] */ || first === 0x29 /* ) */) {
      if (this.depth) this.close();
      return;
    }
    const kind = kinds[first]!;
    if (kind) this.node(kind, bytes, start + 1, end);
  }

  private preamble(bytes: Uint8Array, start: number, end: number) {
    let field: "unit" | "magnification" | "offsetX" | "offsetY";
    if (startsWith(bytes, start, end, UNIT)) {
      field = "unit";
      this.at = start + UNIT.length;
    } else if (startsWith(bytes, start, end, MAGNIFICATION)) {
      field = "magnification";
      this.at = start + MAGNIFICATION.length;
    } else if (startsWith(bytes, start, end, X_OFFSET)) {
      field = "offsetX";
      this.at = start + X_OFFSET.length;
    } else if (startsWith(bytes, start, end, Y_OFFSET)) {
      field = "offsetY";
      this.at = start + Y_OFFSET.length;
    } else {
      if (startsWith(bytes, start, end, CONTENT))
        this.section = Section.Content;
      return;
    }
    const value = this.int(bytes, end);
    if (Number.isNaN(value) || this.at !== end)
      throw new SyncTexError("Invalid SyncTeX preamble");
    this[field] = value;
  }

  private input(bytes: Uint8Array, start: number, end: number) {
    this.at = start;
    const tag = this.int(bytes, end);
    if (Number.isNaN(tag) || bytes[this.at] !== COLON) return;
    const path = this.decoder.decode(bytes.subarray(this.at + 1, end));
    const name = this.resolveInput ? this.resolveInput(path) : path;
    if (name === undefined) {
      this.files.set(tag, -1);
      return;
    }
    let id = this.ids.get(name);
    if (id === undefined) {
      id = this.names.push(name) - 1;
      this.ids.set(name, id);
    }
    this.files.set(tag, id);
  }

  // <kind><tag>,<line>[,<column>]:<h>,<v>[:<W>[,<H>,<D>]]
  private node(kind: Kind, bytes: Uint8Array, start: number, end: number) {
    this.at = start;
    while (bytes[this.at] === SPACE) this.at++;
    const tag = this.int(bytes, end);
    if (bytes[this.at++] !== COMMA) return;
    const line = this.int(bytes, end);
    if (bytes[this.at] === COMMA) {
      this.at++;
      this.int(bytes, end);
    }
    if (bytes[this.at++] !== COLON) return;
    const h = this.int(bytes, end);
    if (bytes[this.at++] !== COMMA) return;
    let v: number;
    if (bytes[this.at] === EQUALS) {
      this.at++;
      v = this.lastV;
    } else v = this.int(bytes, end);
    let width = 0;
    let height = 0;
    let depth = 0;
    if (this.at < end) {
      if (bytes[this.at++] !== COLON) return;
      width = this.int(bytes, end);
      if (this.at < end) {
        if (bytes[this.at++] !== COMMA) return;
        height = this.int(bytes, end);
        if (bytes[this.at++] !== COMMA) return;
        depth = this.int(bytes, end);
      }
    }
    if (this.at !== end) return;
    if (
      !(
        fits(tag) &&
        fits(line) &&
        fits(h) &&
        fits(v) &&
        fits(width) &&
        fits(height) &&
        fits(depth)
      )
    )
      throw new SyncTexError("Invalid SyncTeX coordinates");
    this.lastV = v;
    const parent = this.depth ? this.stack[this.depth - 1]! : null;
    // Nodes outside any box are form contents, in the form's coordinates.
    if (!parent && kind !== Kind.VBox && kind !== Kind.HBox) return;
    const file = this.files.get(tag) ?? -1;
    const index = this.add(kind, file, line, h, v, width, height, depth);
    if (parent) {
      parent.before = parent.last;
      parent.last = index;
      if (kind !== Kind.HBox) {
        // A horizontal box counts toward its parent's mean line when it
        // closes; other nodes count with their line, as it is then.
        if (parent.first < 0) parent.first = index;
        parent.weight++;
        parent.sum += line;
      }
    }
    switch (kind) {
      case Kind.VBox:
      case Kind.HBox: {
        const { slot, wideSlot } = this.nodes;
        const box = this.openBox(index, kind, slot, wideSlot);
        box.file = file;
        box.line = line;
        box.h = h;
        box.v = v;
        box.width = width;
        box.height = height;
        box.depth = depth;
        if (kind === Kind.HBox) {
          // The leading boundary takes the first child's line when the box
          // closes.
          box.last = this.add(Kind.BoxBoundary, file, line, h, v, 0, 0, 0);
        }
        break;
      }
      case Kind.Boundary: {
        const box = parent!;
        this.contain(box, h, v, 0, 0, 0);
        if (
          this.waiting.length > box.waitingFrom ||
          (index === box.node + 2 && box.kind === Kind.HBox)
        )
          this.waiting.push(index);
        break;
      }
      case Kind.Kern:
        this.settle(file, line);
        // A kern's position is recorded after the move.
        this.contain(
          parent!,
          width > 0 ? h - width : h,
          v,
          Math.abs(width),
          0,
          0,
        );
        this.lastKern = index;
        this.beforeKern = parent!.before;
        this.lastGlue = -1;
        return;
      case Kind.Glue:
        this.settle(file, line);
        this.contain(parent!, h, v, 0, 0, 0);
        if (this.lastKern >= 0) this.lastGlue = index;
        else this.lastKern = this.lastGlue = -1;
        return;
      case Kind.Math:
        this.settle(file, line);
        this.contain(parent!, h, v, 0, 0, 0);
        break;
      case Kind.Rule:
      case Kind.VoidVBox:
        this.settle(file, line);
        break;
      // Rules and void vertical boxes don't grow the box: rules are
      // sometimes far too big.
      case Kind.VoidHBox:
        this.settle(file, line);
        this.contain(
          parent!,
          width < 0 ? h + width : h,
          v,
          Math.abs(width),
          height,
          depth,
        );
        break;
    }
    this.lastKern = this.lastGlue = -1;
  }

  private add(
    kind: Kind,
    file: number,
    line: number,
    h: number,
    v: number,
    width: number,
    height: number,
    depth: number,
  ) {
    if (this.nodes.count >= this.maxNodes)
      throw new SyncTexError("SyncTeX file has too many nodes");
    return this.nodes.add(
      kind,
      this.depth ? this.stack[this.depth - 1]!.node : -1,
      file,
      line,
      h,
      v,
      width,
      height,
      depth,
    );
  }

  private openBox(node: number, kind: Kind, slot: number, wideSlot: number) {
    let box = this.stack[this.depth];
    if (!box) this.stack.push((box = new OpenBox()));
    this.depth++;
    box.node = node;
    box.kind = kind;
    box.slot = slot;
    box.wideSlot = wideSlot;
    box.first = box.last = box.before = -1;
    box.weight = box.sum = 0;
    box.waitingFrom = this.waiting.length;
    return box;
  }

  private close() {
    const box = this.stack[--this.depth]!;
    const n = this.nodes;
    let mean = 0;
    let weight = 0;
    if (box.kind === Kind.HBox) {
      const leading = box.node + 1;
      if (box.first >= 0) {
        n.setLine(leading, n.line(box.first));
        weight = box.weight;
        mean = Math.floor((box.sum + Math.floor(weight / 2)) / weight);
      } else {
        weight = 1;
        mean = box.line;
      }
      // Added while the box is still the innermost, so that it is a child.
      this.depth++;
      this.add(
        Kind.BoxBoundary,
        n.file(box.last),
        n.line(box.last),
        box.h + box.width,
        box.v,
        0,
        0,
        0,
      );
      this.depth--;
      n.setH(leading, box.h);
      if (this.lastKern >= 0 && this.lastGlue >= 0 && this.beforeKern >= 0) {
        n.copyLine(this.lastKern, this.beforeKern);
        n.copyLine(this.lastGlue, this.beforeKern);
        n.hide(this.lastKern);
        n.hide(this.lastGlue);
      }
    }
    this.waiting.length = box.waitingFrom;
    n.closeBox(
      box.node,
      box.slot,
      box.wideSlot,
      box.h,
      box.width,
      box.height,
      box.depth,
      mean,
    );
    this.settle(box.file, box.line);
    // Only a horizontal box grows its parent, and counts toward its mean
    // line, with the weight of what it holds.
    const parent = this.depth ? this.stack[this.depth - 1]! : null;
    if (parent && box.kind === Kind.HBox) {
      if (parent.first < 0) parent.first = box.node;
      parent.weight += weight;
      parent.sum += mean * weight;
      this.contain(
        parent,
        box.width < 0 ? box.h + box.width : box.h,
        box.v,
        Math.abs(box.width),
        box.height,
        box.depth,
      );
    }
    this.lastKern = this.lastGlue = -1;
    if (box.kind === Kind.HBox) this.seal();
  }

  // Gives the waiting `x` nodes of the innermost open box the file and line
  // of the node that follows them.
  private settle(file: number, line: number) {
    if (!this.depth) return;
    const box = this.stack[this.depth - 1]!;
    const waiting = this.waiting;
    if (waiting.length === box.waitingFrom) return;
    const n = this.nodes;
    for (let j = box.waitingFrom; j < waiting.length; j++) {
      const x = waiting[j]!;
      box.sum += line - n.line(x);
      n.setFileLine(x, file, line);
    }
    waiting.length = box.waitingFrom;
  }

  // Lets the builder seal the nodes whose line and file can no longer
  // change: all but those from the outermost open horizontal box's leading
  // boundary on, and the waiting `x` nodes.
  private seal() {
    let end = this.nodes.count;
    if (this.waiting.length) end = Math.min(end, this.waiting[0]!);
    for (let d = 0; d < this.depth; d++)
      if (this.stack[d]!.kind === Kind.HBox) {
        end = Math.min(end, this.stack[d]!.node + 1);
        break;
      }
    this.nodes.seal(end);
  }

  private closeAll() {
    while (this.depth) this.close();
  }

  // Grows a horizontal box's visible size to hold a box, as the reference
  // parser's _synctex_make_hbox_contain_box does (one side at a time).
  private contain(
    box: OpenBox,
    left: number,
    v: number,
    width: number,
    height: number,
    depth: number,
  ) {
    if (box.kind !== Kind.HBox) return;
    const right = left + width;
    const top = v - height;
    const bottom = v + depth;
    const min = box.h;
    const max = min + box.width;
    if (left < min) {
      box.h = left;
      box.width = max - left;
    } else if (right > max) box.width = right - min;
    if (top < box.v - box.height) box.height = box.v - top;
    else if (bottom > box.v + box.depth) box.depth = bottom - box.v;
  }

  // Reads a decimal integer at the cursor; NaN when there is none.
  private int(bytes: Uint8Array, end: number) {
    let i = this.at;
    const negative = bytes[i] === MINUS;
    if (negative) i++;
    const first = i;
    let value = 0;
    while (i < end) {
      const digit = bytes[i]! - 0x30;
      if (digit < 0 || digit > 9) break;
      value = value * 10 + digit;
      i++;
    }
    this.at = i;
    if (i === first || i - first > 15) return Number.NaN;
    return negative ? -value : value;
  }
}

// A box being read. Horizontal boxes keep their visible size here until they
// close, and what they need for their mean line.
class OpenBox {
  node = 0;
  kind = Kind.VBox;
  file = 0;
  /** The box's rows among nodes with a size and with a width. */
  slot = 0;
  wideSlot = 0;
  line = 0;
  h = 0;
  v = 0;
  width = 0;
  height = 0;
  depth = 0;
  /** The first child after the leading boundary, or -1. */
  first = -1;
  /** The last child, and the one before it. */
  last = -1;
  before = -1;
  /** The weight and weighted sum of the children's lines. */
  weight = 0;
  sum = 0;
  waitingFrom = 0;
}

// False for NaN too.
function fits(value: number) {
  return value >= -INT32_MAX && value <= INT32_MAX;
}

function startsWith(
  bytes: Uint8Array,
  start: number,
  end: number,
  prefix: Uint8Array,
) {
  if (end - start < prefix.length) return false;
  for (let i = 0; i < prefix.length; i++)
    if (bytes[start + i] !== prefix[i]) return false;
  return true;
}
