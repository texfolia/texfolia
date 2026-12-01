// An incremental JavaScript port of ProseDocument, for the benchmark: the same
// algorithm as the Rust crate (incremental mask, checkpoints at top-level line
// starts with the furthest offset read, convergence with the old parse), on
// JavaScript strings and objects.
import { macroSignatures, type ArgumentKind, type MacroSignature } from "../../test/reference/macros.js";
import type { ProseItem, ProseMode, ProseOptions, ProseRole } from "../../test/reference/extract.js";
import type { WordCounts, WordEvent } from "../../test/reference/count.js";
import { decodeLatexWord } from "./accents.js";
import { isSpace } from "./mask.js";

// --- Mask -------------------------------------------------------------------

const LF = 10;
const CR = 13;
const literals = ["verbatim*", "verbatim", "lstlisting", "minted", "Verbatim"];
const isWordAscii = (c: number) =>
  (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95;

function verbEnd(text: string, at: number) {
  if (at >= text.length) return -1;
  const delimiter = text.charCodeAt(at);
  if (isWordAscii(delimiter) || isSpace(delimiter)) return -1;
  for (let i = at + 1; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === delimiter) return i + 1;
    if (c === LF) return -1;
  }
  return -1;
}
function blank(text: string, from: number, to: number) {
  let out = "";
  let run = from;
  for (let i = from; i < to; i++) {
    const c = text.charCodeAt(i);
    if (c === LF || c === CR) {
      out += " ".repeat(i - run) + text[i];
      run = i + 1;
    }
  }
  return out + " ".repeat(to - run);
}

type Block = [begin: number, end: number];

/**
 * Masks `text` from `index` (between matches), recording verbatim blocks, up
 * to the first line start outside a block where `stop` is true. Returns the
 * masked text from `index` and where it stopped.
 */
function scanMask(text: string, index: number, blocks: Block[], stop: (index: number) => boolean) {
  const n = text.length;
  let out = "";
  let last = index;
  while (index < n) {
    const c = text.charCodeAt(index);
    if (c === LF) {
      index++;
      if (stop(index)) return { masked: out + text.slice(last, index), stop: index };
      continue;
    }
    if (c === 37) {
      let end = index + 1;
      while (end < n) {
        const d = text.charCodeAt(end);
        if (d === LF || d === CR) break;
        end++;
      }
      out += text.slice(last, index) + " ".repeat(end - index);
      last = index = end;
      continue;
    }
    if (c !== 92) {
      index++;
      continue;
    }
    if (text.startsWith("verb", index + 1)) {
      const after = index + 5;
      let end = -1;
      if (text.charCodeAt(after) === 42) end = verbEnd(text, after + 1);
      if (end === -1) end = verbEnd(text, after);
      if (end !== -1) {
        out += text.slice(last, index) + blank(text, index, end);
        last = index = end;
        continue;
      }
    }
    if (text.startsWith("begin{", index + 1)) {
      const name = index + 7;
      const literal = literals.find((l) => text.startsWith(l, name) && text.charCodeAt(name + l.length) === 125);
      if (literal) {
        const body = name + literal.length + 1;
        const found = text.indexOf(`\\end{${literal}}`, body);
        const end = found === -1 ? n : found;
        out += text.slice(last, body) + blank(text, body, end);
        blocks.push([index, end]);
        last = index = end;
        continue;
      }
    }
    const next = text.charCodeAt(index + 1);
    index += next === 92 || next === 37 ? 2 : 1;
  }
  return { masked: out + text.slice(last), stop: n };
}

// --- Parser -------------------------------------------------------------------

const sectionLevels = new Map(
  ["part", "chapter", "section", "subsection", "subsubsection", "paragraph", "subparagraph"].map(
    (name, level) => [name, level],
  ),
);
const starred = (names: string[]) => new Set(names.flatMap((name) => [name, `${name}*`]));
const skippedEnvironments = starred([
  "equation", "align", "alignat", "flalign", "gather", "multline", "eqnarray", "displaymath",
  "math", "split", "dmath", "dgroup", "verbatim", "Verbatim", "lstlisting", "minted", "comment",
  "tikzpicture", "pgfpicture", "picture", "filecontents", "thebibliography",
]);
const uncountedBodies = starred([
  "figure", "table", "wrapfigure", "wraptable", "sidewaysfigure", "sidewaystable", "tabular",
  "tabularx", "tabulary", "array", "longtable", "tabu", "supertabular", "xtabular",
]);
const environmentArguments: Record<string, number> = { minipage: 1, multicols: 1 };
const bodyArguments: Record<string, number> = {
  tabular: 1, "tabular*": 2, tabularx: 2, tabulary: 2, array: 1, longtable: 1,
  supertabular: 1, xtabular: 1, wrapfigure: 2, wraptable: 2,
};
const captionMacros = new Set(["caption", "footnote", "footnotetext", "marginpar"]);
const citeMacro = /^(?:[a-z]*cite[a-z]*|nocite)$/i;
const wordParts = /(?:\\[^a-zA-Z]\s*(?:\{[^{}]*\})?|[^.{}-])+/gu;

const letters = new Uint8Array(65536);
const letterPattern = /[\p{L}\p{N}]/u;
function isLetter(c: number) {
  if (c < 128) return (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || (c >= 48 && c <= 57);
  if (c !== c) return false;
  let known = letters[c];
  if (!known) letters[c] = known = letterPattern.test(String.fromCharCode(c)) ? 1 : 2;
  return known === 1;
}
const isAccent = (c: number) => c === 39 || c === 34 || c === 96 || c === 94 || c === 126 || c === 61 || c === 46;
const isNameChar = (c: number) => (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || c === 64;

type Prose = { type: "prose"; from: number; to: number; role: ProseRole; preamble: boolean };
type Item = ProseItem;
type Checkpoint = { index: number; items: number; horizon: number };

function signatures(check: boolean, extra: Readonly<Record<string, MacroSignature>>) {
  const result = new Map<string, readonly ArgumentKind[]>();
  for (const table of [macroSignatures, extra])
    for (const [name, signature] of Object.entries(table))
      if (check || signature.only !== "check") result.set(name, signature.arguments);
      else result.delete(name);
  return result;
}

const upperBound = (array: readonly number[], value: number) => {
  let low = 0;
  let high = array.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (array[mid]! <= value) low = mid + 1;
    else high = mid;
  }
  return low;
};
function partition<T>(array: readonly T[], predicate: (value: T) => boolean) {
  let low = 0;
  let high = array.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (predicate(array[mid]!)) low = mid + 1;
    else high = mid;
  }
  return low;
}

type Old = { checkpoints: Checkpoint[]; from: number; stable: number; delta: number };

/**
 * Parses `source` from checkpoint state, appending items and checkpoints.
 * Returns where it stopped and the old checkpoint it converged at, if any.
 */
function parse(
  source: string,
  known: Map<string, readonly ArgumentKind[]>,
  lineStarts: number[],
  start: number,
  base: number,
  startHorizon: number,
  old: Old | undefined,
) {
  const length = source.length;
  const items: Item[] = [];
  const checkpoints: Checkpoint[] = [];
  let horizon = startHorizon;
  let converged = -1;
  let inWord = false;
  let wordRole: ProseRole = "text";
  let wordStart = 0;
  let wordEnd = 0;
  let preamble = false;
  let depth = 0;
  const read = (index: number) => {
    if (index > horizon) horizon = index;
  };

  function endWord() {
    if (!inWord) return;
    inWord = false;
    items.push({ type: "prose", from: wordStart, to: wordEnd, role: wordRole, preamble });
  }
  function letter(role: ProseRole, from: number, to: number) {
    if (!inWord) {
      wordRole = role;
      wordStart = from;
    }
    wordEnd = to;
    inWord = true;
  }
  function skipSpace(index: number) {
    while (index < length && isSpace(source.charCodeAt(index))) index++;
    read(index);
    return index;
  }
  let unclosed = false;
  function groupEnd(start: number, open = 123, close = 125) {
    read(start);
    if (source.charCodeAt(start) !== open) return -1;
    unclosed = false;
    let depth = 1;
    for (let index = start + 1; index < length; index++) {
      const c = source.charCodeAt(index);
      if (c === 92) index++;
      else if (c === open) depth++;
      else if (c === close && --depth === 0) {
        read(index);
        return index + 1;
      }
    }
    unclosed = true;
    read(length);
    return length;
  }
  const groupText = (start: number, end: number, open = unclosed) => source.slice(start + 1, open ? end : end - 1);
  function skipOptional(index: number) {
    let next = skipSpace(index);
    while (source.charCodeAt(next) === 91) {
      const end = groupEnd(next, 91, 93);
      next = skipSpace(end === -1 ? next + 1 : end);
    }
    return next;
  }
  function skipArguments(index: number, count: number) {
    let next = skipOptional(index);
    for (let n = 0; n < count; n++) {
      const end = groupEnd(next);
      if (end === -1) break;
      next = skipOptional(end);
    }
    return next;
  }
  function skipSignature(index: number, kinds: readonly ArgumentKind[], role: ProseRole, end: number) {
    let last = kinds.length;
    while (last > 0 && kinds[last - 1] === "prose") last--;
    let next = skipOptional(index);
    for (let n = 0; n < last; n++) {
      if (kinds[n] === "prose") {
        if (source.charCodeAt(next) !== 123) break;
        next = skipOptional(run(next + 1, role, true, end));
        continue;
      }
      const after = groupEnd(next);
      if (after === -1) break;
      next = skipOptional(after);
    }
    return next;
  }
  function indexOf(needle: string, from: number) {
    const found = source.indexOf(needle, from);
    read(found === -1 ? length : found + needle.length);
    return found;
  }
  function skipTo(index: number, end: string) {
    const found = indexOf(end, index);
    return found === -1 ? length : found + end.length;
  }
  function skipInlineMath(index: number) {
    for (; index < length; index++) {
      const c = source.charCodeAt(index);
      if (c === 92) index++;
      else if (c === 36) {
        read(index);
        return index + 1;
      }
    }
    read(length);
    return length;
  }
  /** Records a checkpoint; true if the old parse had one here too. */
  function checkpoint(index: number) {
    checkpoints.push({ index, items: base + items.length, horizon });
    if (old && index >= old.stable) {
      const oldIndex = index - old.delta;
      const list = old.checkpoints;
      let low = old.from;
      let high = list.length;
      while (low < high) {
        const mid = (low + high) >>> 1;
        if (list[mid]!.index < oldIndex) low = mid + 1;
        else high = mid;
      }
      if (low < list.length && list[low]!.index === oldIndex) {
        converged = low;
        return true;
      }
    }
    return false;
  }

  function run(start: number, role: ProseRole, nested: boolean, end: number): number {
    const top = ++depth === 1;
    let index = start;
    while (index < end) {
      const c = source.charCodeAt(index);
      if (index > horizon) horizon = index;
      if (isLetter(c)) {
        if (!inWord) {
          wordRole = role;
          wordStart = index;
          inWord = true;
        }
        wordEnd = ++index;
        continue;
      }
      if (inWord && (c === 39 || c === 0x2019 || c === 46 || c === 45)) {
        read(index + 1);
        if (isLetter(source.charCodeAt(index + 1))) {
          index++;
          continue;
        }
      }
      if (c === 123) {
        index = run(index + 1, role, true, end);
        continue;
      }
      if (c === 125) {
        if (nested) {
          depth--;
          return index + 1;
        }
        endWord();
        index++;
        continue;
      }
      if (c === 36) {
        endWord();
        read(index + 1);
        index = source.charCodeAt(index + 1) === 36 ? skipTo(index + 2, "$$") : skipInlineMath(index + 1);
        continue;
      }
      if (c !== 92) {
        endWord();
        index++;
        if (top && c === LF && checkpoint(index)) {
          depth--;
          return index;
        }
        continue;
      }
      read(index + 2);
      const next = source.charCodeAt(index + 1);
      if (isAccent(next)) {
        const after = source.charCodeAt(index + 2);
        if (after === 123 || isLetter(after)) {
          const from = index;
          if (after === 123) {
            const close = groupEnd(index + 2);
            index = close === -1 ? end : close;
          } else index += 3;
          letter(role, from, index);
          continue;
        }
      }
      endWord();
      if (next === 40) {
        index = skipTo(index + 2, "\\)");
        continue;
      }
      if (next === 91) {
        index = skipTo(index + 2, "\\]");
        continue;
      }
      let stop = index + 1;
      const limit = Math.min(index + 40, length);
      while (stop < limit && isNameChar(source.charCodeAt(stop))) stop++;
      read(stop + 1);
      if (stop === index + 1) {
        index = next === 92 ? skipOptional(index + 2) : index + 2;
        continue;
      }
      const name = source.slice(index + 1, stop);
      const at = index;
      index = stop;
      if (source.charCodeAt(index) === 42) index++;
      index = command(name, at, index, role, end);
    }
    endWord();
    depth--;
    return index;
  }
  function nestedRun(start: number, role: ProseRole, end: number) {
    const after = run(start, role, true, end);
    endWord();
    return after;
  }
  function command(name: string, at: number, index: number, role: ProseRole, end: number): number {
    if (name === "begin" || name === "end") {
      const start = skipSpace(index);
      const close = groupEnd(start);
      if (close === -1) return index;
      const environment = groupText(start, close).trim();
      if (environment === "document") {
        items.push({ type: "document", from: at, open: name === "begin" });
        return close;
      }
      if (name === "end") return close;
      if (skippedEnvironments.has(environment)) return skipTo(close, `\\end{${environment}}`);
      if (uncountedBodies.has(environment)) {
        const found = indexOf(`\\end{${environment}}`, close);
        const bodyEnd = found === -1 ? end : Math.min(found, end);
        run(skipArguments(close, bodyArguments[environment] ?? 0), "uncounted", false, bodyEnd);
        return bodyEnd;
      }
      if (environment === "abstract") items.push({ type: "heading", from: at, title: "Abstract" });
      return skipArguments(close, environmentArguments[environment] ?? 0);
    }
    const level = sectionLevels.get(name);
    if (level !== undefined) {
      const shortStart = skipSpace(index);
      const shortEnd = groupEnd(shortStart, 91, 93);
      const shortOpen = unclosed;
      const start = skipSpace(shortEnd === -1 ? index : shortEnd);
      const titleEnd = groupEnd(start);
      if (titleEnd === -1) return index;
      const raw = shortEnd === -1 ? groupText(start, titleEnd) : groupText(shortStart, shortEnd, shortOpen);
      items.push({
        type: "section",
        from: at,
        level,
        line: upperBound(lineStarts, index),
        title:
          raw
            .replace(/\\[a-zA-Z]+\*?\s*/g, "")
            .replace(/[{}$]/g, "")
            .replace(/\s+/g, " ")
            .trim() || name,
      });
      return nestedRun(start + 1, role === "uncounted" ? role : "headers", end);
    }
    if (name === "input" || name === "include" || name === "subfile") {
      const start = skipSpace(index);
      const close = groupEnd(start);
      let target: string | undefined;
      if (close !== -1) target = groupText(start, close);
      else if (name === "input") {
        let stop = start;
        while (stop < length) {
          const c = source.charCodeAt(stop);
          if (isSpace(c) || c === 37 || c === 123 || c === 125 || c === 92) break;
          stop++;
        }
        read(stop);
        if (stop > start) target = source.slice(start, stop);
      }
      const trimmed = target?.trim();
      if (trimmed) items.push({ type: "include", from: at, target: trimmed });
      return close !== -1 ? close : start + (target?.length ?? 0);
    }
    if (captionMacros.has(name)) {
      const start = skipOptional(index);
      if (source.charCodeAt(start) !== 123) return start;
      return nestedRun(start + 1, "captions", end);
    }
    if (name === "title") {
      const start = skipOptional(index);
      if (source.charCodeAt(start) !== 123) return start;
      preamble = true;
      const after = nestedRun(start + 1, "headers", end);
      preamble = false;
      return after;
    }
    if (name.length >= 4 && citeMacro.test(name)) return skipArguments(index, 1);
    if (name === "def") {
      const body = indexOf("{", index);
      if (body === -1) return end;
      return groupEnd(body);
    }
    const kinds = known.get(name);
    if (kinds) return skipSignature(index, kinds, role, end);
    return index;
  }

  const stop = run(start, "text", false, length);
  return { stop, items, checkpoints, converged, horizon };
}

/** `array.splice(start, count, ...inserted)` without spreading a large list. */
function replace<T>(array: T[], start: number, count: number, inserted: T[]) {
  const tail = array.slice(start + count);
  array.length = start;
  for (const value of inserted) array.push(value);
  for (const value of tail) array.push(value);
}

// --- Document -------------------------------------------------------------------

function commonPrefix(a: string, b: string, from = 0) {
  const n = Math.min(a.length, b.length);
  let i = from;
  while (i < n && a.charCodeAt(i) === b.charCodeAt(i)) i++;
  return i;
}

export class JsProseDocument {
  #text = "";
  #masked = "";
  #blocks: Block[] = [];
  #lineStarts: number[] = [0];
  #items: Item[] = [];
  #checkpoints: Checkpoint[] = [];
  #known: Map<string, readonly ArgumentKind[]>;
  #check: boolean;
  reparsed = 0;

  constructor(text: string, { mode = "count", macros = {} }: ProseOptions = {}) {
    this.#check = mode === "check";
    this.#known = signatures(this.#check, macros);
    this.#text = text;
    const blocks: Block[] = [];
    this.#masked = scanMask(text, 0, blocks, () => false).masked;
    this.#blocks = blocks;
    for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) this.#lineStarts.push(i + 1);
    this.#parse(0, 0, undefined, 0);
  }

  setText(text: string) {
    const old = this.#text;
    const oldLength = old.length;
    const newLength = text.length;
    const prefix = commonPrefix(old, text);
    if (prefix === oldLength && prefix === newLength) {
      this.reparsed = 0;
      return;
    }
    const limit = Math.min(oldLength, newLength) - prefix;
    let suffix = 0;
    while (suffix < limit && old.charCodeAt(oldLength - 1 - suffix) === text.charCodeAt(newLength - 1 - suffix)) suffix++;
    const delta = newLength - oldLength;
    const stable = newLength - suffix;

    // Mask again from the edited line (or its verbatim block).
    const lineStarts = this.#lineStarts;
    const line = lineStarts[upperBound(lineStarts, prefix) - 1]!;
    const oldBlocks = this.#blocks;
    const firstBlock = partition(oldBlocks, ([, end]) => end < line);
    const around = oldBlocks[firstBlock];
    const resume = around && around[0] < line ? around[0] : line;
    const blocks = oldBlocks.slice(0, firstBlock);
    const insideOld = (at: number) => {
      const block = oldBlocks[partition(oldBlocks, ([, end]) => end < at)];
      return block !== undefined && block[0] < at && at < block[1];
    };
    const scanned = scanMask(text, resume, blocks, (index) => index > stable && !insideOld(index - delta));
    const oldMasked = this.#masked;
    let masked = oldMasked.slice(0, resume) + scanned.masked;
    const stop = scanned.stop;
    if (stop < newLength) {
      masked += oldMasked.slice(stop - delta);
      const from = partition(oldBlocks, ([begin]) => begin < stop - delta);
      for (let i = from; i < oldBlocks.length; i++) blocks.push([oldBlocks[i]![0] + delta, oldBlocks[i]![1] + delta]);
    }
    this.#masked = masked;
    this.#blocks = blocks;

    // Line starts.
    const keepLines = upperBound(lineStarts, prefix);
    const tailFrom = upperBound(lineStarts, oldLength - suffix);
    const next = lineStarts.slice(0, keepLines);
    for (let i = text.indexOf("\n", prefix); i !== -1 && i < stable; i = text.indexOf("\n", i + 1)) next.push(i + 1);
    for (let i = tailFrom; i < lineStarts.length; i++) next.push(lineStarts[i]! + delta);
    const lines = next.length - lineStarts.length;
    this.#lineStarts = next;
    this.#text = text;

    const unchanged = Math.min(prefix, stop, commonPrefix(oldMasked, masked, resume));
    const keep = partition(this.#checkpoints, (c) => c.horizon < unchanged);
    this.#parse(keep, delta, Math.max(stop, stable), lines);
  }

  #parse(keep: number, delta: number, stable: number | undefined, lines: number) {
    const restart = this.#checkpoints[keep - 1];
    const [start, base, horizon] = restart ? [restart.index, restart.items, restart.horizon] : [0, 0, 0];
    const result = parse(
      this.#masked,
      this.#known,
      this.#lineStarts,
      start,
      base,
      horizon,
      stable === undefined ? undefined : { checkpoints: this.#checkpoints, from: keep, stable, delta },
    );
    this.reparsed = result.stop - start;
    const items = this.#items;
    const checkpoints = this.#checkpoints;
    if (result.converged === -1) {
      items.length = base;
      for (const item of result.items) items.push(item);
      checkpoints.length = keep;
      for (const c of result.checkpoints) checkpoints.push(c);
      return;
    }
    const at = checkpoints[result.converged]!;
    const added = result.items.length;
    replace(items, base, at.items - base, result.items);
    for (let i = base + added; i < items.length; i++) {
      const item = items[i]!;
      item.from += delta;
      if (item.type === "prose") item.to += delta;
      else if (item.type === "section") item.line += lines;
    }
    const offset = base + added - at.items;
    const count = result.checkpoints.length;
    replace(checkpoints, keep, result.converged + 1 - keep, result.checkpoints);
    for (let i = keep + count; i < checkpoints.length; i++) {
      const c = checkpoints[i]!;
      c.index += delta;
      c.items += offset;
      c.horizon = Math.max(c.horizon + delta, result.horizon);
    }
  }

  /** The words between `\begin{document}` and `\end{document}`, in check mode. */
  #body() {
    let bodyStart = 0;
    let bodyEnd = this.#text.length;
    const begin = /\\begin\s*\{document\}/.exec(this.#masked);
    if (begin) {
      bodyStart = begin.index + begin[0].length;
      const end = this.#masked.indexOf("\\end{document}", bodyStart);
      if (end !== -1) bodyEnd = end;
    }
    return [bodyStart, bodyEnd] as const;
  }

  /** Visits each prose span `extractProse` would report. */
  #spans(visit: (from: number, to: number, item: Prose) => void, markers?: (item: Item) => void) {
    const text = this.#text;
    const check = this.#check;
    const [bodyStart, bodyEnd] = check ? this.#body() : [0, 0];
    for (const item of this.#items) {
      if (item.type !== "prose") {
        markers?.(item);
        continue;
      }
      if (!check) {
        visit(item.from, item.to, item);
        continue;
      }
      if (!item.preamble && (item.from < bodyStart || item.to > bodyEnd)) continue;
      let simple = true;
      for (let i = item.from; i < item.to; i++) {
        const c = text.charCodeAt(i);
        if (c === 92 || c === 46 || c === 45 || c === 123 || c === 125) {
          simple = false;
          break;
        }
      }
      if (simple) visit(item.from, item.to, item);
      else
        for (const part of text.slice(item.from, item.to).matchAll(wordParts)) {
          const from = item.from + part.index;
          visit(from, from + part[0].length, item);
        }
    }
  }

  items(): ProseItem[] {
    const out: ProseItem[] = [];
    this.#spans(
      (from, to, { role, preamble }) => out.push({ type: "prose", from, to, role, preamble }),
      (item) => out.push({ ...item }),
    );
    return out;
  }

  words() {
    const text = this.#text;
    const ranges: number[] = [];
    const words: string[] = [];
    this.#spans((from, to) => {
      ranges.push(from, to);
      words.push(decodeLatexWord(text.slice(from, to)));
    });
    return { ranges: Uint32Array.from(ranges), words };
  }

  wordEvents(): WordEvent[] {
    const events: WordEvent[] = [];
    let last: ({ type: "count"; preamble?: boolean } & WordCounts) | undefined;
    const add = (key: keyof WordCounts, preamble: boolean) => {
      if (last && !last.preamble === !preamble) last[key]++;
      else {
        last = { type: "count", text: 0, headers: 0, captions: 0, ...(preamble && { preamble }) };
        last[key] = 1;
        events.push(last);
      }
    };
    for (const item of this.#items) {
      if (item.type === "prose") {
        if (item.role !== "uncounted") add(item.role, item.preamble);
        continue;
      }
      if (item.type === "heading") {
        add("headers", false);
        continue;
      }
      last = undefined;
      if (item.type === "section") events.push({ type: "section", level: item.level, line: item.line, title: item.title });
      else if (item.type === "include") events.push({ type: "include", target: item.target });
      else events.push({ type: "document", open: item.open });
    }
    return events;
  }
}

export type { ProseMode };
