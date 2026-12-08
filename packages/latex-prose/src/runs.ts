import type { ProseDocument, ProseRole } from "./extract.js";
import { maskLatexSource } from "./mask.js";

/**
 * A run of prose, such as a paragraph, a heading or a footnote, as plain text
 * for a grammar checker, with a map back to the LaTeX source.
 */
export type ProseRun = {
  /** The run as plain text: one line, with LaTeX markup taken out. */
  text: string;
  role: ProseRole;
  /**
   * The run carries on a sentence or starts in a place where a lowercase
   * start is normal, such as after a footnote, in a list item, a table cell
   * or after an environment, rather than at a paragraph or heading.
   */
  continued: boolean;
  /**
   * Segments as `textFrom, sourceFrom, sourceTo, exact` quadruples, in order.
   * An exact segment is the source copied as is; any other segment, such as
   * a decoded word, a placeholder or a space standing for markup, maps to its
   * whole source range. Read it with `proseRunSource`.
   */
  map: number[];
  /**
   * `from, to` pairs of `text` that stand for content the run can't show,
   * such as math (`X`), citations (`[1]`) and references (`1`).
   */
  placeholders: number[];
};

const mathEnvironments = new Set(
  [
    "equation",
    "align",
    "alignat",
    "flalign",
    "gather",
    "multline",
    "eqnarray",
    "displaymath",
    "math",
    "dmath",
    "dgroup",
  ].flatMap((name) => [name, `${name}*`]),
);
const citeMacro = /^[a-z]*cite[a-z]*$/i;
const refMacros = new Set([
  "ref",
  "eqref",
  "pageref",
  "autoref",
  "Autoref",
  "cref",
  "Cref",
  "cpageref",
  "Cpageref",
  "vref",
  "Vref",
  "labelcref",
  "nameref",
  "Nameref",
]);
// Macros that typeset nothing in the text, so their arguments are dropped.
const invisibleMacros = new Set([
  "label",
  "index",
  "nocite",
  "glossary",
  "vspace",
  "hspace",
  "phantom",
  "hphantom",
  "vphantom",
  "addcontentsline",
  "addtocontents",
  "setcounter",
  "addtocounter",
  "setlength",
  "addtolength",
  "color",
  "pagecolor",
  "enlargethispage",
  "hypertarget",
  "pdfbookmark",
  "footnotemark",
  "markboth",
  "markright",
  "thispagestyle",
  "pagestyle",
  "includegraphics",
]);
const spaceMacros = new Set([
  "quad",
  "qquad",
  "enspace",
  "enskip",
  "thinspace",
  "space",
  "newline",
  "linebreak",
  "nolinebreak",
  "break",
  "nobreakspace",
  "hfill",
  "hfil",
]);
const textMacros: Record<string, string> = {
  LaTeX: "LaTeX",
  LaTeXe: "LaTeX2e",
  TeX: "TeX",
  BibTeX: "BibTeX",
  XeTeX: "XeTeX",
  XeLaTeX: "XeLaTeX",
  LuaTeX: "LuaTeX",
  LuaLaTeX: "LuaLaTeX",
  pdfTeX: "pdfTeX",
  pdfLaTeX: "pdfLaTeX",
  dots: "…",
  ldots: "…",
  textellipsis: "…",
  textendash: "–",
  textemdash: "—",
  S: "§",
  P: "¶",
  textsection: "§",
  textparagraph: "¶",
  copyright: "©",
  textcopyright: "©",
  textregistered: "®",
  texttrademark: "™",
  textdegree: "°",
  textpercent: "%",
  textasciitilde: "~",
  textbackslash: "\\",
  textbar: "|",
  textless: "<",
  textgreater: ">",
  slash: "/",
  today: "1 January 2000",
};
// Escaped characters that typeset themselves.
const escapes = new Set(["%", "&", "$", "#", "_", "{", "}"]);
// Control symbols that typeset a space.
const spaceSymbols = new Set([",", ";", ":", ">", " ", "\t", "\n", "\r"]);
const blankLine = /\n[^\S\n]*\n/;
// A gap that needs no LaTeX scanning: spaces and plain punctuation.
const special = /[\\%$&~{}#^_`'-]/;

const isLetter = (c: number) =>
  (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || c === 64;
const isSpaceCode = (c: number) =>
  c === 32 || c === 9 || c === 10 || c === 13 || c === 12 || c === 0xa0;

type CachedRun = {
  run: ProseRun;
  from: number;
  to: number;
  firstItem: number;
  startsClean: boolean;
};

type CachedRuns = {
  entries: CachedRun[];
  runs: ProseRun[];
};

const runsCache = new WeakMap<ProseDocument, CachedRuns>();

/** `list.splice(start, count, ...inserted)`, without spreading a long list. */
function spliceList<T>(list: T[], start: number, count: number, inserted: T[]) {
  if (inserted.length < 4096) {
    list.splice(start, count, ...inserted);
    return;
  }
  const tail = list.slice(start + count);
  list.length = start;
  for (const value of inserted) list.push(value);
  for (const value of tail) list.push(value);
}

/** Builds the runs of one document (or dirty slice), segment by segment. */
class Runs {
  readonly entries: CachedRun[] = [];
  private pieces: string[] = [];
  private length = 0;
  private map: number[] = [];
  private placeholders: number[] = [];
  private role: ProseRole = "text";
  private continued = false;
  private words = 0;
  private firstItem = -1;
  private firstWordFrom = -1;
  private spaceFrom = -1;
  private spaceTo = -1;
  /** Whether the pending space is a single space in the source. */
  private spaceExact = false;
  /** The boundary before the next run: 0 none, 1 continued, 2 paragraph. */
  next: number;

  constructor(initialNext: 1 | 2 = 2) {
    this.next = initialNext;
  }

  /** Whether tokens have been buffered for a run that has not been flushed yet. */
  hasPending(): boolean {
    return this.length > 0;
  }

  /** Ends the current run; the next one starts a paragraph or continues. */
  boundary(paragraph: boolean) {
    this.flush();
    const kind = paragraph ? 2 : 1;
    if (kind > this.next) this.next = kind;
  }

  /** Spacing in the source, which becomes at most one space. */
  space(from: number, to: number, exact = false) {
    if (!this.length) return;
    if (this.spaceFrom < 0) {
      this.spaceFrom = from;
      this.spaceExact = exact;
    } else this.spaceExact = false;
    this.spaceTo = to;
  }

  word(
    text: string,
    from: number,
    to: number,
    role: ProseRole,
    exact: boolean,
    rawItemIndex: number,
  ) {
    if (this.words === 0) {
      this.firstItem = rawItemIndex;
      this.firstWordFrom = from;
    }
    this.role = role;
    this.words++;
    this.emit(text, from, to, exact);
  }

  /** Content the run can't show, such as math, as a placeholder. */
  placeholder(text: string, from: number, to: number) {
    const start = this.length + (this.spaceFrom >= 0 ? 1 : 0);
    this.emit(text, from, to, false);
    this.placeholders.push(start, start + text.length);
  }

  emit(text: string, from: number, to: number, exact: boolean) {
    if (!this.length) {
      this.continued = this.next === 1;
      this.next = 0;
    } else if (this.spaceFrom >= 0)
      this.segment(" ", this.spaceFrom, this.spaceTo, this.spaceExact);
    this.spaceFrom = -1;
    this.segment(text, from, to, exact);
  }

  private segment(text: string, from: number, to: number, exact: boolean) {
    const map = this.map;
    const n = map.length;
    // An exact segment that carries on the one before extends it.
    if (
      exact &&
      n &&
      map[n - 1] === 1 &&
      map[n - 2] === from &&
      (map[n - 4] as number) + (from - (map[n - 3] as number)) === this.length
    )
      map[n - 2] = to;
    else map.push(this.length, from, to, exact ? 1 : 0);
    this.pieces.push(text);
    this.length += text.length;
  }

  private flush() {
    if (this.words) {
      const map = this.map;
      const from = map[1] as number;
      const to = map.at(-2) as number;
      const run: ProseRun = {
        text: this.pieces.join(""),
        role: this.role,
        continued: this.continued,
        map,
        placeholders: this.placeholders,
      };
      this.entries.push({
        run,
        from,
        to,
        firstItem: this.firstItem,
        startsClean: from === this.firstWordFrom,
      });
    }
    if (this.length) {
      this.pieces = [];
      this.length = 0;
      this.map = [];
      this.placeholders = [];
      this.words = 0;
      this.firstItem = -1;
      this.firstWordFrom = -1;
    }
    this.spaceFrom = -1;
  }

  finish() {
    this.flush();
    return this.entries;
  }
}

/**
 * Builds cached runs for raw items `[startItem, endItem)`.
 * When `stopGapAt >= 0`, also scans the trailing gap up to `stopGapAt` so the
 * last dirty run gets its trailing punctuation and flushes at the boundary
 * before the unchanged suffix.
 */
function buildRunsRange(
  document: ProseDocument,
  startItem: number,
  endItem: number,
  initialNext: 1 | 2,
  stopGapAt: number,
  suffixRole?: ProseRole,
  suffixPreamble?: boolean,
): { entries: CachedRun[]; cleanEnd: boolean; endNext: number } {
  const source = document.text;
  const rawItems = document.rawItems();
  const [bodyStart, bodyEnd] = document.bodyRange();
  const runs = new Runs(initialNext);
  let previous = -1;
  let previousPreamble = false;
  let previousRole: ProseRole = "text";

  for (let i = startItem; i < endItem; i++) {
    const item = rawItems[i]!;
    if (item.type !== "prose") {
      if (previous >= 0) {
        gap(runs, source, previous, item.from);
        runs.boundary(true);
        previous = -1;
      }
      continue;
    }
    if (!item.preamble && (item.from < bodyStart || item.to > bodyEnd))
      continue;
    const parts = document.rawWordParts(i, item);
    for (let p = 0; p < parts.length; p += 3) {
      const from = item.from + (parts[p] as number);
      const to = item.from + (parts[p + 1] as number);
      const word = parts[p + 2] as string;
      if (previous >= 0) {
        gap(runs, source, previous, from);
        if (item.role !== previousRole || item.preamble !== previousPreamble)
          runs.boundary(item.role === "headers" || previousRole === "headers");
      }
      const exact = word.length === to - from && source.startsWith(word, from);
      runs.word(word, from, to, item.role, exact, i);
      previous = to;
      previousRole = item.role;
      previousPreamble = item.preamble;
    }
  }

  if (stopGapAt >= 0) {
    if (previous >= 0) {
      gap(runs, source, previous, stopGapAt);
      if (
        suffixRole !== undefined &&
        (suffixRole !== previousRole || suffixPreamble !== previousPreamble)
      ) {
        runs.boundary(suffixRole === "headers" || previousRole === "headers");
      }
    }
    const cleanEnd = !runs.hasPending();
    return { entries: runs.entries, cleanEnd, endNext: runs.next };
  }

  return { entries: runs.finish(), cleanEnd: true, endNext: runs.next };
}

/**
 * Splits a check-mode document's prose into runs: paragraphs, headings,
 * captions, footnotes, list items and table cells, each as plain text with a
 * map to the source. Between words, LaTeX is read the way it typesets:
 * spacing and ties become one space, punctuation is kept, `--` and `---`
 * become dashes, and markup such as `\emph{` disappears. Math, citations and
 * references become placeholders (see `ProseRun.placeholders`); labels,
 * index entries and other invisible macros are dropped.
 *
 * Results are cached per `ProseDocument` and updated incrementally for dirty
 * blocks after `setText`.
 */
export function proseRuns(document: ProseDocument): ProseRun[] {
  if (document.mode !== "check")
    throw new Error("proseRuns needs a ProseDocument in check mode.");

  const dirty = document.consumeRunsDirty();
  const cached = runsCache.get(document);
  if (cached && !dirty) return cached.runs;

  const rawItems = document.rawItems();

  if (cached && dirty && !dirty.full && cached.entries.length > 0) {
    const entries = cached.entries;
    // First run whose end reaches or passes `dirty.from`.
    let low = 0;
    let high = entries.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (entries[mid]!.to < dirty.from) low = mid + 1;
      else high = mid;
    }
    // Step back at least 1 run so the gap before `dirty.from` is re-scanned.
    let keepPrefix = Math.max(0, low - 1);
    while (keepPrefix > 0 && !entries[keepPrefix]!.startsClean) keepPrefix--;

    // First run strictly after `dirty.toOld` whose preceding gap is also after `dirty.toOld`.
    low = keepPrefix;
    high = entries.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (entries[mid]!.from <= dirty.toOld) low = mid + 1;
      else high = mid;
    }
    let keepSuffix = low;
    if (keepSuffix > 0 && entries[keepSuffix - 1]!.to <= dirty.toOld) {
      keepSuffix++;
    }
    while (keepSuffix < entries.length && !entries[keepSuffix]!.startsClean) {
      keepSuffix++;
    }

    const startItem = keepPrefix === 0 ? 0 : entries[keepPrefix]!.firstItem;
    const hasSuffix = keepSuffix < entries.length;
    const endItem = hasSuffix
      ? entries[keepSuffix]!.firstItem + dirty.itemDelta
      : rawItems.length;

    if (startItem >= 0 && startItem <= endItem && endItem <= rawItems.length) {
      const initialNext: 1 | 2 =
        keepPrefix === 0 ? 2 : entries[keepPrefix]!.run.continued ? 1 : 2;
      const suffixNext = hasSuffix
        ? entries[keepSuffix]!.run.continued
          ? 1
          : 2
        : 2;
      const stopGapAt = hasSuffix
        ? entries[keepSuffix]!.from + dirty.delta
        : -1;
      const suffixItem = hasSuffix ? rawItems[endItem] : undefined;
      const rebuilt = buildRunsRange(
        document,
        startItem,
        endItem,
        initialNext,
        stopGapAt,
        suffixItem?.type === "prose" ? suffixItem.role : undefined,
        suffixItem?.type === "prose" ? suffixItem.preamble : undefined,
      );

      if (
        rebuilt.cleanEnd &&
        (!hasSuffix ||
          rebuilt.endNext === suffixNext ||
          (rebuilt.endNext === 0 && !entries[keepSuffix]!.run.continued))
      ) {
        const delta = dirty.delta;
        const itemDelta = dirty.itemDelta;
        if (delta !== 0 || itemDelta !== 0) {
          for (let i = keepSuffix; i < entries.length; i++) {
            const entry = entries[i]!;
            entry.from += delta;
            entry.to += delta;
            entry.firstItem += itemDelta;
            if (delta !== 0) {
              const map = entry.run.map;
              for (let m = 0; m < map.length; m += 4) {
                (map[m + 1] as number) += delta;
                (map[m + 2] as number) += delta;
              }
            }
          }
        }
        const replacedRuns = rebuilt.entries.map((e) => e.run);
        spliceList(
          entries,
          keepPrefix,
          keepSuffix - keepPrefix,
          rebuilt.entries,
        );
        spliceList(
          cached.runs,
          keepPrefix,
          keepSuffix - keepPrefix,
          replacedRuns,
        );
        return cached.runs;
      }
    }
  }

  const full = buildRunsRange(document, 0, rawItems.length, 2, -1);
  const runs = full.entries.map((e) => e.run);
  runsCache.set(document, { entries: full.entries, runs });
  return runs;
}

/** Reads the LaTeX between two words, or before a marker. */
function gap(runs: Runs, source: string, from: number, to: number) {
  // Most gaps are one space.
  if (to - from === 1 && source.charCodeAt(from) === 32) {
    runs.space(from, to, true);
    return;
  }
  const original = source.slice(from, to);
  if (!special.test(original)) {
    plain(runs, original, from);
    return;
  }
  const m =
    original.includes("%") || original.includes("\\")
      ? maskLatexSource(original)
      : original;
  const end = m.length;
  let i = 0;
  while (i < end) {
    const c = m.charCodeAt(i);
    const at = from + i;
    if (isSpaceCode(c)) {
      let j = i + 1;
      while (j < end && isSpaceCode(m.charCodeAt(j))) j++;
      if (j - i > 1 && blankLine.test(original.slice(i, j)))
        runs.boundary(true);
      else runs.space(at, from + j, j - i === 1 && original[i] === " ");
      i = j;
      continue;
    }
    switch (c) {
      case 92: {
        i = command(runs, m, from, i);
        continue;
      }
      case 36: {
        // $…$ or $$…$$
        const double = m.charCodeAt(i + 1) === 36;
        const close = findMath(m, i + (double ? 2 : 1), double ? "$$" : "$");
        const stop = close < 0 ? end : close;
        runs.placeholder("X", at, from + stop);
        i = stop;
        continue;
      }
      case 126: // ~
        runs.space(at, at + 1);
        i++;
        continue;
      case 38: // &
        runs.boundary(false);
        i++;
        continue;
      case 45: {
        let j = i + 1;
        while (j < end && m.charCodeAt(j) === 45) j++;
        const dash = j - i === 2 ? "–" : j - i === 3 ? "—" : undefined;
        if (dash) runs.emit(dash, at, from + j, false);
        else runs.emit(original.slice(i, j), at, from + j, true);
        i = j;
        continue;
      }
      case 123: // {
      case 125: // }
      case 35: // #
      case 94: // ^
      case 95: // _
        i++;
        continue;
      default:
        runs.emit(original[i] as string, at, at + 1, true);
        i++;
    }
  }
}

/** A gap of spaces and plain punctuation. */
function plain(runs: Runs, text: string, from: number) {
  let i = 0;
  while (i < text.length) {
    let j = i;
    while (j < text.length && isSpaceCode(text.charCodeAt(j))) j++;
    if (j > i) {
      if (j - i > 1 && blankLine.test(text.slice(i, j))) runs.boundary(true);
      else runs.space(from + i, from + j, j - i === 1 && text[i] === " ");
      i = j;
      continue;
    }
    while (j < text.length && !isSpaceCode(text.charCodeAt(j))) j++;
    runs.emit(text.slice(i, j), from + i, from + j, true);
    i = j;
  }
}

/** Reads a command at `i` (a backslash) and returns where it ends. */
function command(runs: Runs, m: string, from: number, i: number): number {
  const end = m.length;
  const at = from + i;
  let j = i + 1;
  if (j >= end) return end;
  if (!isLetter(m.charCodeAt(j))) {
    // A control symbol.
    const symbol = m[j] as string;
    j++;
    if (symbol === "\\") {
      if (m[j] === "*") j++;
      j = skipGroups(m, j, "[")[0];
      runs.space(at, from + j);
    } else if (symbol === "(" || symbol === "[") {
      const close = m.indexOf(symbol === "(" ? "\\)" : "\\]", j);
      const stop = close === -1 ? end : close + 2;
      runs.placeholder("X", at, from + stop);
      return stop;
    } else if (escapes.has(symbol)) runs.emit(symbol, at, from + j, false);
    else if (spaceSymbols.has(symbol)) runs.space(at, from + j);
    return j;
  }
  while (j < end && isLetter(m.charCodeAt(j))) j++;
  const name = m.slice(i + 1, j);
  if (m[j] === "*") j++;
  if (name === "par") {
    runs.boundary(true);
    return j;
  }
  if (name === "item") {
    runs.boundary(false);
    return skipGroups(m, skipSpaces(m, j), "[")[0];
  }
  if (name === "begin" || name === "end") {
    const open = skipSpaces(m, j);
    if (m[open] !== "{") return j;
    const close = m.indexOf("}", open);
    if (close === -1) return end;
    const environment = m.slice(open + 1, close).trim();
    j = close + 1;
    if (mathEnvironments.has(environment)) {
      if (name === "end") return j;
      const finish = m.indexOf(`\\end{${environment}}`, j);
      const stop = finish === -1 ? end : finish + environment.length + 6;
      runs.placeholder("X", at, from + stop);
      return stop;
    }
    runs.boundary(false);
    return skipGroups(m, j, "[{")[0];
  }
  if (name === "nocite" || invisibleMacros.has(name)) {
    const [stop] = skipGroups(m, j, "[{");
    // Prose in an invisible argument, such as an index entry, is its own run.
    if (m[stop] === "{") runs.boundary(false);
    return stop;
  }
  if (citeMacro.test(name) || refMacros.has(name)) {
    const [stop] = skipGroups(m, j, "[{");
    runs.placeholder(refMacros.has(name) ? "1" : "[1]", at, from + stop);
    return stop;
  }
  if (spaceMacros.has(name)) {
    runs.space(at, from + j);
    return j;
  }
  const text = textMacros[name];
  if (text !== undefined) {
    if (m.startsWith("{}", j)) j += 2;
    runs.emit(text, at, from + j, false);
    return j;
  }
  // Any other macro: arguments closed within the gap aren't prose, or they
  // would hold words, so visible ones become a placeholder.
  const [stop, visible] = skipGroups(m, j, "[{");
  if (visible) runs.placeholder("X", at, from + stop);
  return stop;
}

function skipSpaces(m: string, i: number) {
  while (i < m.length && isSpaceCode(m.charCodeAt(i))) i++;
  return i;
}

/**
 * Skips the groups right after `i` that open with one of `opens` and close
 * before the end of `m`. Returns where they end, and whether a brace group
 * held anything that typesets: a letter, digit or other non-markup text.
 */
function skipGroups(m: string, i: number, opens: string): [number, boolean] {
  let visible = false;
  for (;;) {
    const open = m[i];
    if (open === undefined || !opens.includes(open)) return [i, visible];
    const close = closeGroup(m, i);
    if (close < 0) return [i, visible];
    if (
      open === "{" &&
      /[^\s{}]/.test(m.slice(i + 1, close - 1).replace(/\\[a-zA-Z@]+\*?/g, ""))
    )
      visible = true;
    i = close;
  }
}

/** Where the group opening at `i` closes (after its delimiter), or -1. */
function closeGroup(m: string, i: number) {
  const open = m.charCodeAt(i);
  const close = open === 123 ? 125 : 93;
  let depth = 0;
  for (let j = i; j < m.length; j++) {
    const c = m.charCodeAt(j);
    if (c === 92) j++;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) return j + 1;
  }
  return -1;
}

/** Where math opened before `i` closes with `delimiter` (after it), or -1. */
function findMath(m: string, i: number, delimiter: "$" | "$$") {
  for (let j = i; j < m.length; j++) {
    const c = m.charCodeAt(j);
    if (c === 92) j++;
    else if (c === 36 && m.startsWith(delimiter, j))
      return j + delimiter.length;
  }
  return -1;
}

/**
 * The source range of `from, to` in a run's text. A range inside a segment
 * that isn't exact, such as a decoded word or a placeholder, grows to the
 * whole segment.
 */
export function proseRunSource(
  run: ProseRun,
  from: number,
  to: number,
): { from: number; to: number } {
  const start = locate(run.map, from, false);
  const end = to > from ? locate(run.map, to, true) : start;
  return { from: start, to: Math.max(start, end) };
}

function locate(map: number[], position: number, end: boolean) {
  // The last segment starting at or before the position (before it, for an
  // end position, so a range ending at a segment boundary stays in it).
  let low = 0;
  let high = map.length / 4;
  while (low < high) {
    const mid = (low + high) >>> 1;
    const start = map[mid * 4] as number;
    if (end ? start < position : start <= position) low = mid + 1;
    else high = mid;
  }
  const k = Math.max(0, low - 1) * 4;
  const textFrom = map[k] as number;
  const sourceFrom = map[k + 1] as number;
  const sourceTo = map[k + 2] as number;
  if (map[k + 3] === 1)
    return Math.min(sourceTo, sourceFrom + Math.max(0, position - textFrom));
  return end ? sourceTo : sourceFrom;
}
