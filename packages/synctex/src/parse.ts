import { Kind, Nodes } from "./nodes.js";
import { SyncTex } from "./synctex.js";

export type SyncTexOptions = {
  /**
   * Maps an input path, as TeX recorded it, to your own name for the file, or
   * returns `undefined` for files you don't know, such as installed packages
   * and classes. Searches never return those files. Without it, every input
   * keeps its recorded path.
   */
  resolveInput?: (path: string) => string | undefined;
  /** Stops reading after this many uncompressed bytes. Default 256 MiB. */
  maxBytes?: number;
  /** Stops reading after this many nodes. Default 8,000,000. */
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

const kinds: Record<number, Kind> = {
  0x5b /* [ */: Kind.VBox,
  0x28 /* ( */: Kind.HBox,
  0x76 /* v */: Kind.VoidVBox,
  0x68 /* h */: Kind.VoidHBox,
  0x6b /* k */: Kind.Kern,
  0x67 /* g */: Kind.Glue,
  0x24 /* $ */: Kind.Math,
  0x72 /* r */: Kind.Rule,
  0x78 /* x */: Kind.Boundary,
};

/**
 * Reads SyncTeX v1 records as they arrive, one chunk of uncompressed bytes at
 * a time, into a tree of nodes stored as integer columns. It builds the same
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

  private readonly nodes = new Nodes(4096, 256);
  private readonly pages: number[] = [];
  private readonly pageStarts: number[] = [];
  private page = 0;
  private form = 0;
  private lastV = 0;
  // Open boxes, innermost last.
  private readonly open: number[] = [];
  // Per open box, the `x` nodes at its start, waiting for the line of the
  // next node of another kind: their own line is often wrong.
  private readonly pending: number[][] = [];
  // A box ending with a kern then a glue (as a paragraph's last line ends
  // with \parfillskip) gives both the line of the node before them.
  private lastKern = -1;
  private lastGlue = -1;

  // Cursor of the record being scanned.
  private at = 0;

  constructor(options: SyncTexOptions = {}) {
    this.resolveInput = options.resolveInput;
    this.maxBytes = options.maxBytes ?? 256 * 1024 * 1024;
    this.maxNodes = options.maxNodes ?? 8_000_000;
  }

  push(chunk: Uint8Array) {
    this.bytes += chunk.byteLength;
    if (this.bytes > this.maxBytes)
      throw new SyncTexError("SyncTeX file is too large");
    let start = 0;
    if (this.carry) {
      const end = chunk.indexOf(NL);
      const tail = end < 0 ? chunk : chunk.subarray(0, end);
      const joined = new Uint8Array(this.carry.byteLength + tail.byteLength);
      joined.set(this.carry);
      joined.set(tail, this.carry.byteLength);
      if (end < 0) {
        this.keep(joined);
        return;
      }
      this.carry = null;
      this.record(joined, 0, joined.byteLength);
      start = end + 1;
    }
    for (;;) {
      const end = chunk.indexOf(NL, start);
      if (end < 0) break;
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
    this.nodes.trim();
    const scale = 65781.76; // Scaled points per PDF point.
    return new SyncTex({
      names: this.names,
      pages: this.pages,
      pageStarts: [...this.pageStarts, this.nodes.count],
      unit: (this.unit * this.magnification) / 1000 / scale,
      offsetX: (this.offsetX * this.unit) / scale,
      offsetY: (this.offsetY * this.unit) / scale,
      bound: Math.trunc(1_500_000 / (this.magnification / 1000)),
      nodes: this.nodes,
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
      if (this.open.length) this.close();
      return;
    }
    const kind = kinds[first];
    if (kind !== undefined) this.node(kind, bytes, start + 1, end);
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
    if (!(
      fits(tag) &&
      fits(line) &&
      fits(h) &&
      fits(v) &&
      fits(width) &&
      fits(height) &&
      fits(depth)
    ))
      throw new SyncTexError("Invalid SyncTeX coordinates");
    this.lastV = v;
    const parent = this.open.at(-1) ?? -1;
    // Nodes outside any box are form contents, in the form's coordinates.
    if (parent < 0 && kind !== Kind.VBox && kind !== Kind.HBox) return;
    const file = this.files.get(tag) ?? -1;
    const index = this.add(kind, file, line, h, v, width, height, depth);
    const n = this.nodes;
    switch (kind) {
      case Kind.VBox:
        this.open.push(index);
        this.pending.push([]);
        break;
      case Kind.HBox:
        this.open.push(index);
        this.pending.push([]);
        // The leading boundary takes the first child's line when the box
        // closes.
        this.add(Kind.BoxBoundary, file, line, h, v, 0, 0, 0);
        break;
      case Kind.Boundary: {
        this.contain(parent, h, v, 0, 0, 0);
        const waiting = this.pending.at(-1)!;
        if (
          waiting.length ||
          (index === parent + 2 && n.kind[parent] === Kind.HBox)
        )
          waiting.push(index);
        break;
      }
      case Kind.Kern:
        this.settle(index);
        // A kern's position is recorded after the move.
        this.contain(
          parent,
          width > 0 ? h - width : h,
          v,
          Math.abs(width),
          0,
          0,
        );
        this.lastKern = index;
        this.lastGlue = -1;
        return;
      case Kind.Glue:
        this.settle(index);
        this.contain(parent, h, v, 0, 0, 0);
        if (this.lastKern >= 0) this.lastGlue = index;
        else this.lastKern = this.lastGlue = -1;
        return;
      case Kind.Math:
        this.settle(index);
        this.contain(parent, h, v, 0, 0, 0);
        break;
      case Kind.Rule:
      case Kind.VoidVBox:
        this.settle(index);
        break;
      // Rules and void vertical boxes don't grow the box: rules are
      // sometimes far too big.
      case Kind.VoidHBox:
        this.settle(index);
        this.contain(
          parent,
          width < 0 ? h + width : h,
          v,
          Math.abs(width),
          n.height(index),
          n.depth(index),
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
      this.open.at(-1) ?? -1,
      file,
      line,
      h,
      v,
      width,
      height,
      depth,
    );
  }

  private close() {
    const box = this.open.at(-1)!;
    const n = this.nodes;
    if (n.kind[box] === Kind.HBox) {
      const leading = box + 1;
      const children = siblings(n, leading, n.count);
      if (children.length > 1) {
        n.line[leading] = n.line[children[1]!]!;
        let weight = 0;
        let sum = 0;
        for (const child of children.slice(1)) {
          const w = n.kind[child] === Kind.HBox ? n.weight(child) : 0;
          if (w) {
            weight += w;
            sum += n.mean(child) * w;
          } else {
            weight++;
            sum += n.kind[child] === Kind.HBox ? n.mean(child) : n.line[child]!;
          }
        }
        n.setMean(
          box,
          Math.floor((sum + Math.floor(weight / 2)) / weight),
          weight,
        );
      } else {
        n.setMean(box, n.line[box]!, 1);
      }
      const last = children.at(-1)!;
      this.add(
        Kind.BoxBoundary,
        n.file[last]!,
        n.line[last]!,
        n.h[box]! + n.width[box]!,
        n.v[box]!,
        0,
        0,
        0,
      );
      n.h[leading] = n.h[box]!;
      n.v[leading] = n.v[box]!;
      if (this.lastKern >= 0 && this.lastGlue >= 0) {
        const before = children[children.indexOf(this.lastKern) - 1];
        if (before !== undefined) {
          n.file[this.lastKern] = n.file[this.lastGlue] = n.file[before]!;
          n.line[this.lastKern] = n.line[this.lastGlue] = n.line[before]!;
          n.hidden[this.lastKern] = n.hidden[this.lastGlue] = 1;
        }
      }
    }
    this.open.pop();
    this.pending.pop();
    n.setEnd(box, n.count);
    this.settle(box);
    // Only a horizontal box grows its parent.
    const parent = n.kind[box] === Kind.HBox ? (this.open.at(-1) ?? -1) : -1;
    const width = n.width[box]!;
    this.contain(
      parent,
      width < 0 ? n.h[box]! + width : n.h[box]!,
      n.v[box]!,
      Math.abs(width),
      n.height(box),
      n.depth(box),
    );
    this.lastKern = this.lastGlue = -1;
  }

  // Gives the waiting `x` nodes of the innermost open box the file and line
  // of a node.
  private settle(node: number) {
    const waiting = this.pending.at(-1);
    if (!waiting?.length) return;
    const n = this.nodes;
    for (const x of waiting) {
      n.file[x] = n.file[node]!;
      n.line[x] = n.line[node]!;
    }
    waiting.length = 0;
  }

  private closeAll() {
    while (this.open.length) this.close();
  }

  // Grows a horizontal box's visible size to hold a box, as the reference
  // parser's _synctex_make_hbox_contain_box does (one side at a time).
  private contain(
    box: number,
    left: number,
    v: number,
    width: number,
    height: number,
    depth: number,
  ) {
    const n = this.nodes;
    if (box < 0 || n.kind[box] !== Kind.HBox) return;
    const right = left + width;
    const top = v - height;
    const bottom = v + depth;
    const min = n.h[box]!;
    const max = min + n.width[box]!;
    if (left < min) {
      n.h[box] = left;
      n.width[box] = max - left;
    } else if (right > max) n.width[box] = right - min;
    const baseline = n.v[box]!;
    if (top < baseline - n.height(box)) n.setHeight(box, baseline - top);
    else if (bottom > baseline + n.depth(box))
      n.setDepth(box, bottom - baseline);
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
    if (i === first || i - first > 15) return NaN;
    return negative ? -value : value;
  }
}

// False for NaN too.
function fits(value: number) {
  return value >= -INT32_MAX && value <= INT32_MAX;
}

/** The children of a box, from its first child up to `end`. */
export function siblings(n: Nodes, first: number, end: number) {
  const list: number[] = [];
  for (let i = first; i < end; i = n.end(i)) list.push(i);
  return list;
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
