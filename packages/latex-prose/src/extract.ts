import { decodeLatexWord } from "./accents.js";
import {
  type ArgumentKind,
  type MacroSignature,
  macroSignatures,
} from "./macros.js";
import { type Block, isSpace, maskFrom, maskWithBlocks } from "./mask.js";

/**
 * Where a span of prose is. `text`, `headers` and `captions` are texcount's
 * three counts (captions include footnotes). `uncounted` is prose texcount
 * leaves out, such as float bodies and table cells.
 */
export type ProseRole = "text" | "headers" | "captions" | "uncounted";

/** A word of prose and its range in the source. */
export type ProseSpan = {
  type: "prose";
  from: number;
  to: number;
  role: ProseRole;
  /**
   * The word is typeset from the preamble, such as `\title`, so it counts
   * even though it is outside the document body.
   */
  preamble: boolean;
};

/** Document structure, reported in source order between the words. */
export type ProseMarker =
  /** A sectioning command; `level` is 0 for `\part` to 6 for `\subparagraph`. */
  | {
      type: "section";
      from: number;
      level: number;
      title: string;
      line: number;
    }
  /** A heading the class typesets without a source word, such as Abstract. */
  | { type: "heading"; from: number; title: string }
  /** `\input`, `\include` or `\subfile`, with its target as written. */
  | { type: "include"; from: number; target: string }
  /** `\begin{document}` (`open`) or `\end{document}`. */
  | { type: "document"; from: number; open: boolean };

export type ProseItem = ProseSpan | ProseMarker;

/**
 * - `count`: texcount's rules, for word counts. Every word is reported whole,
 *   wherever it is; the caller decides what the document body is.
 * - `check`: for spell and grammar checking. Arguments that hold keys, paths,
 *   units or code are skipped too (signatures with `only: "check"`), words
 *   outside the document body are dropped unless typeset from the preamble,
 *   and hyphenated or dotted words such as `well-known` are split into parts.
 */
export type ProseMode = "count" | "check";

export type ProseOptions = {
  mode?: ProseMode;
  /** More macro signatures, which take precedence over the built-in ones. */
  macros?: Readonly<Record<string, MacroSignature>>;
};

/** The words of a file as parallel lists, which are cheap to build. */
export type ProseWords = {
  /** `from, to` pairs: each word's range in the source. */
  ranges: Uint32Array;
  /** Each word as typeset, as `decodeLatexWord` returns it. */
  words: string[];
};

const LF = 10;

const sectionLevels = new Map(
  [
    "part",
    "chapter",
    "section",
    "subsection",
    "subsubsection",
    "paragraph",
    "subparagraph",
  ].map((name, level) => [name, level]),
);
const starred = (names: string[]) =>
  new Set(names.flatMap((name) => [name, `${name}*`]));
// Math and literal environments, whose bodies are skipped.
const skippedEnvironments = starred([
  "equation",
  "align",
  "alignat",
  "flalign",
  "gather",
  "multline",
  "eqnarray",
  "displaymath",
  "math",
  "split",
  "dmath",
  "dgroup",
  "verbatim",
  "Verbatim",
  "lstlisting",
  "minted",
  "comment",
  "tikzpicture",
  "pgfpicture",
  "picture",
  "filecontents",
  "thebibliography",
]);
// Like texcount, float and table bodies are not counted, but captions and
// footnotes inside them are.
const uncountedBodies = starred([
  "figure",
  "table",
  "wrapfigure",
  "wraptable",
  "sidewaysfigure",
  "sidewaystable",
  "tabular",
  "tabularx",
  "tabulary",
  "array",
  "longtable",
  "tabu",
  "supertabular",
  "xtabular",
]);
// Arguments to skip after \begin{env}: optional and required counts.
const environmentArguments: Record<string, number> = {
  minipage: 1,
  multicols: 1,
};
// Column specifications and widths that open uncounted bodies.
const bodyArguments: Record<string, number> = {
  tabular: 1,
  "tabular*": 2,
  tabularx: 2,
  tabulary: 2,
  array: 1,
  longtable: 1,
  supertabular: 1,
  xtabular: 1,
  wrapfigure: 2,
  wraptable: 2,
};
const captionMacros = new Set([
  "caption",
  "footnote",
  "footnotetext",
  "marginpar",
]);
const citeMacro = /^(?:[a-z]*cite[a-z]*|nocite)$/i;
// Parts of a word to check: split on hyphens, dots and braces, but not within
// accent commands.
const wordParts = /(?:\\[^a-zA-Z]\s*(?:\{[^{}]*\})?|[^.{}-])+/gu;

// Whether each UTF-16 code unit is in `[\p{L}\p{N}]`: 0 unknown, 1 yes, 2 no.
const letters = new Uint8Array(65536);
const letterPattern = /[\p{L}\p{N}]/u;
function isLetter(c: number) {
  if (c < 128)
    return (
      (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || (c >= 48 && c <= 57)
    );
  if (Number.isNaN(c)) return false; // Past the end.
  let known = letters[c];
  if (!known)
    letters[c] = known = letterPattern.test(String.fromCharCode(c)) ? 1 : 2;
  return known === 1;
}
const isAccent = (c: number) =>
  c === 39 ||
  c === 34 ||
  c === 96 ||
  c === 94 ||
  c === 126 ||
  c === 61 ||
  c === 46;
const isNameCharacter = (c: number) =>
  (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || c === 64;

type Signatures = ReadonlyMap<string, readonly ArgumentKind[]>;
const signatureTables = [
  new WeakMap<object, Signatures>(),
  new WeakMap<object, Signatures>(),
];
const noMacros = {};

/** The macro signatures that apply in a mode, keyed by macro name. */
function signatures(
  check: boolean,
  extra: Readonly<Record<string, MacroSignature>>,
) {
  const cache = signatureTables[check ? 1 : 0] as WeakMap<object, Signatures>;
  let result = cache.get(extra);
  if (!result) {
    const table = new Map<string, readonly ArgumentKind[]>();
    for (const source of [macroSignatures, extra])
      for (const [name, signature] of Object.entries(source))
        if (check || signature.only !== "check")
          table.set(name, signature.arguments);
        else table.delete(name);
    cache.set(extra, (result = table));
  }
  return result;
}

/** How many elements of a sorted list are at most `value`. */
function upperBound(list: readonly number[], value: number) {
  let low = 0;
  let high = list.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if ((list[mid] as number) <= value) low = mid + 1;
    else high = mid;
  }
  return low;
}

/** How many elements of a list start with `predicate` true. */
function partition<T>(list: readonly T[], predicate: (value: T) => boolean) {
  let low = 0;
  let high = list.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (predicate(list[mid] as T)) low = mid + 1;
    else high = mid;
  }
  return low;
}

/**
 * Where `a` and `b` first differ, from `from`. Comparing slices is much faster
 * than comparing characters one by one.
 */
function commonPrefix(a: string, b: string, from = 0) {
  const n = Math.min(a.length, b.length);
  let i = from;
  for (let size = 4096; size >= 8; size >>= 3)
    while (i + size <= n && a.slice(i, i + size) === b.slice(i, i + size))
      i += size;
  while (i < n && a.charCodeAt(i) === b.charCodeAt(i)) i++;
  return i;
}

/** How many characters `a` and `b` share at their ends, up to `limit`. */
function commonSuffix(a: string, b: string, limit: number) {
  const la = a.length;
  const lb = b.length;
  let i = 0;
  for (let size = 4096; size >= 8; size >>= 3)
    while (
      i + size <= limit &&
      a.slice(la - i - size, la - i) === b.slice(lb - i - size, lb - i)
    )
      i += size;
  while (i < limit && a.charCodeAt(la - 1 - i) === b.charCodeAt(lb - 1 - i))
    i++;
  return i;
}

/** `list.splice(start, count, ...inserted)`, without spreading a long list. */
function replace<T>(list: T[], start: number, count: number, inserted: T[]) {
  if (inserted.length < 4096) {
    list.splice(start, count, ...inserted);
    return;
  }
  const tail = list.slice(start + count);
  list.length = start;
  for (const value of inserted) list.push(value);
  for (const value of tail) list.push(value);
}

/**
 * A line start in the top-level text where the parse can resume: the items
 * before it, and the furthest offset the parse had read (its horizon). An
 * edit after the horizon can't change anything before the checkpoint.
 */
type Checkpoint = { index: number; items: number; horizon: number };

/** The old parse, for an incremental one to converge with. */
type Old = {
  checkpoints: readonly Checkpoint[];
  /** The first old checkpoint that may match. */
  from: number;
  /** Where the unchanged text starts in the new source. */
  stable: number;
  delta: number;
};

/**
 * Parses `source` (masked) from a checkpoint, or from the start. Words are
 * reported whole in every mode; check mode's filtering and splitting is done
 * when the words are read. Stops early at a checkpoint the old parse also
 * had, which it returns as `converged`.
 */
function parse(
  source: string,
  known: Signatures,
  lineStarts: readonly number[],
  start: number,
  base: number,
  horizon: number,
  old: Old | undefined,
) {
  const length = source.length;
  const items: ProseItem[] = [];
  const checkpoints: Checkpoint[] = [];
  let converged = -1;
  let inWord = false;
  let wordRole: ProseRole = "text";
  let wordStart = 0;
  let wordEnd = 0;
  let preamble = false;
  let depth = 0;
  let unclosed = false;

  const read = (index: number) => {
    if (index > horizon) horizon = index;
  };
  function endWord() {
    if (!inWord) return;
    inWord = false;
    items.push({
      type: "prose",
      from: wordStart,
      to: wordEnd,
      role: wordRole,
      preamble,
    });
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
  /**
   * The end of the group opened at `start`, or of the source if it never
   * closes (setting `unclosed`), or -1 if no group opens there.
   */
  function group(start: number, open = 123, close = 125) {
    read(start);
    if (source.charCodeAt(start) !== open) return -1;
    let level = 1;
    for (let index = start + 1; index < length; index++) {
      const c = source.charCodeAt(index);
      if (c === 92) index++;
      else if (c === open) level++;
      else if (c === close && --level === 0) {
        read(index);
        unclosed = false;
        return index + 1;
      }
    }
    read(length);
    unclosed = true;
    return length;
  }
  /** The text of a group from `group`. */
  const groupText = (start: number, end: number, open = unclosed) =>
    source.slice(start + 1, open ? end : end - 1);
  function skipOptional(index: number) {
    let next = skipSpace(index);
    while (source.charCodeAt(next) === 91) {
      const end = group(next, 91, 93);
      next = skipSpace(end === -1 ? next + 1 : end);
    }
    return next;
  }
  function skipArguments(index: number, count: number) {
    let next = skipOptional(index);
    for (let n = 0; n < count; n++) {
      const end = group(next);
      if (end === -1) break;
      next = skipOptional(end);
    }
    return next;
  }
  /**
   * Skips a listed macro's arguments up to its trailing prose ones, which the
   * caller then reads like any other text.
   */
  function skipSignature(
    index: number,
    kinds: readonly ArgumentKind[],
    role: ProseRole,
    end: number,
  ) {
    let last = kinds.length;
    while (last > 0 && kinds[last - 1] === "prose") last--;
    let next = skipOptional(index);
    for (let n = 0; n < last; n++) {
      if (kinds[n] === "prose") {
        if (source.charCodeAt(next) !== 123) break;
        next = skipOptional(run(next + 1, role, true, end));
        continue;
      }
      const after = group(next);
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
    if (!old || index < old.stable) return false;
    const target = index - old.delta;
    const list = old.checkpoints;
    let low = old.from;
    let high = list.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if ((list[mid] as Checkpoint).index < target) low = mid + 1;
      else high = mid;
    }
    if (low === list.length || (list[low] as Checkpoint).index !== target)
      return false;
    converged = low;
    return true;
  }

  /** Parses from `start` as `role`; returns after the matching `}` if nested. */
  function run(
    start: number,
    role: ProseRole,
    nested: boolean,
    end: number,
  ): number {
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
      // Apostrophes, dots and hyphens join letters into one word.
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
        index =
          source.charCodeAt(index + 1) === 36
            ? skipTo(index + 2, "$$")
            : skipInlineMath(index + 1);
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
        // \'e and \"{o} are part of the surrounding word.
        const after = source.charCodeAt(index + 2);
        if (after === 123 || isLetter(after)) {
          const from = index;
          if (after === 123) {
            const close = group(index + 2);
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
      // A command name: up to 39 letters or @.
      let stop = index + 1;
      const limit = Math.min(index + 40, length);
      while (stop < limit && isNameCharacter(source.charCodeAt(stop))) stop++;
      read(stop + 1);
      if (stop === index + 1) {
        // Skip \\[2pt] spacing along with the line break.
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

  /** Parses one argument as a different role, keeping words from spanning it. */
  function nestedRun(start: number, role: ProseRole, end: number) {
    const after = run(start, role, true, end);
    endWord();
    return after;
  }

  /** Handles the command at `at`, whose arguments start at `index`. */
  function command(
    name: string,
    at: number,
    index: number,
    role: ProseRole,
    end: number,
  ): number {
    if (name === "begin" || name === "end") {
      const start = skipSpace(index);
      const close = group(start);
      if (close === -1) return index;
      const environment = groupText(start, close).trim();
      if (environment === "document") {
        items.push({ type: "document", from: at, open: name === "begin" });
        return close;
      }
      if (name === "end") return close;
      if (skippedEnvironments.has(environment))
        return skipTo(close, `\\end{${environment}}`);
      if (uncountedBodies.has(environment)) {
        const found = indexOf(`\\end{${environment}}`, close);
        const bodyEnd = found === -1 ? end : Math.min(found, end);
        run(
          skipArguments(close, bodyArguments[environment] ?? 0),
          "uncounted",
          false,
          bodyEnd,
        );
        return bodyEnd;
      }
      // texcount counts the abstract's implicit heading as one header word.
      if (environment === "abstract")
        items.push({ type: "heading", from: at, title: "Abstract" });
      return skipArguments(close, environmentArguments[environment] ?? 0);
    }
    const level = sectionLevels.get(name);
    if (level !== undefined) {
      const shortStart = skipSpace(index);
      const shortEnd = group(shortStart, 91, 93);
      const shortUnclosed = unclosed;
      const start = skipSpace(shortEnd === -1 ? index : shortEnd);
      const titleEnd = group(start);
      if (titleEnd === -1) return index;
      const title =
        shortEnd === -1
          ? groupText(start, titleEnd)
          : groupText(shortStart, shortEnd, shortUnclosed);
      items.push({
        type: "section",
        from: at,
        level,
        line: upperBound(lineStarts, index),
        title:
          title
            .replace(/\\[a-zA-Z]+\*?\s*/g, "")
            .replace(/[{}$]/g, "")
            .replace(/\s+/g, " ")
            .trim() || name,
      });
      return nestedRun(start + 1, role === "uncounted" ? role : "headers", end);
    }
    if (name === "input" || name === "include" || name === "subfile") {
      const start = skipSpace(index);
      const close = group(start);
      let target: string | undefined;
      if (close !== -1) target = groupText(start, close);
      else if (name === "input") {
        // \input file: /^[^\s%{}\\]+/
        let stop = start;
        while (stop < length) {
          const c = source.charCodeAt(stop);
          if (isSpace(c) || c === 37 || c === 123 || c === 125 || c === 92)
            break;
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
    if (name.length >= 4 && citeMacro.test(name))
      return skipArguments(index, 1);
    if (name === "def") {
      const body = indexOf("{", index);
      return body === -1 ? end : group(body);
    }
    const kinds = known.get(name);
    if (kinds) return skipSignature(index, kinds, role, end);
    // Unknown macros: drop the name and read their arguments as prose.
    return index;
  }

  const stop = run(start, "text", false, length);
  return { stop, items, checkpoints, converged, horizon };
}

/**
 * One file's prose, kept up to date as its text changes. `setText` parses
 * again only the part of the file an edit can affect, so keeping a document
 * per open file makes word counts and checks of large files cheap.
 *
 * The parse records a checkpoint at each line start in the top-level text,
 * with the furthest offset it had read by then. After an edit, it resumes
 * from the last checkpoint that read nothing the edit changed, and stops at
 * the first line start after the edit where the old parse had a checkpoint
 * too. The old items after that are reused, shifted by the edit's length.
 */
/**
 * Incremental edit summary for `proseRuns`.
 * @internal
 */
export type RunsDirty = {
  from: number;
  toOld: number;
  delta: number;
  itemDelta: number;
  full: boolean;
};

export class ProseDocument {
  #text = "";
  #masked = "";
  #blocks: Block[] = [];
  #lineStarts: number[] = [0];
  // Words are kept whole, as count mode reports them.
  #items: ProseItem[] = [];
  // Each word's check-mode parts and decoded text, filled in as read.
  #parts: (WordParts | undefined)[] = [];
  #checkpoints: Checkpoint[] = [];
  #known: Signatures;
  #check: boolean;
  #reparsed = 0;
  #bodyRange: [number, number] = [0, Infinity];
  #dirtyRuns: RunsDirty | null = null;

  constructor(text: string, { mode = "count", macros }: ProseOptions = {}) {
    this.#check = mode === "check";
    this.#known = signatures(this.#check, macros ?? noMacros);
    this.#text = text;
    this.#masked = maskWithBlocks(text, this.#blocks);
    for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1))
      this.#lineStarts.push(i + 1);
    this.#parse(0, 0, undefined, 0);
    this.#bodyRange = this.#computeBody();
  }

  /** The mode the document was made with. */
  get mode(): ProseMode {
    return this.#check ? "check" : "count";
  }

  /** The current text. */
  get text(): string {
    return this.#text;
  }

  /** How many characters the last update parsed again. */
  get reparsed(): number {
    return this.#reparsed;
  }

  /** Replaces the text, parsing again only what the change can affect. */
  setText(text: string): void {
    const old = this.#text;
    const oldLength = old.length;
    const newLength = text.length;
    const prefix = commonPrefix(old, text);
    if (prefix === oldLength && prefix === newLength) {
      this.#reparsed = 0;
      return;
    }
    const suffix = commonSuffix(
      old,
      text,
      Math.min(oldLength, newLength) - prefix,
    );
    const delta = newLength - oldLength;
    // The unchanged text: [0, prefix) and, in the new text, [stable, end).
    const stable = newLength - suffix;

    // Mask again from the start of the edited line, or from the verbatim
    // block that line is in, until a line start in the unchanged text where
    // the old mask was outside a block too.
    const lineStarts = this.#lineStarts;
    const line = lineStarts[upperBound(lineStarts, prefix) - 1] as number;
    const oldBlocks = this.#blocks;
    const first = partition(oldBlocks, ([, end]) => end < line);
    const around = oldBlocks[first];
    const resume = around && around[0] < line ? around[0] : line;
    const blocks = oldBlocks.slice(0, first);
    const insideOldBlock = (at: number) => {
      const block = oldBlocks[partition(oldBlocks, ([, end]) => end < at)];
      return block !== undefined && block[0] < at && at < block[1];
    };
    const scan = maskFrom(
      text,
      resume,
      blocks,
      (index) => index > stable && !insideOldBlock(index - delta),
    );
    const stop = scan.stop;
    const oldMasked = this.#masked;
    let masked = oldMasked.slice(0, resume) + scan.masked;
    if (stop < newLength) {
      // The old mask holds from here on.
      masked += oldMasked.slice(stop - delta);
      for (
        let i = partition(oldBlocks, ([begin]) => begin < stop - delta);
        i < oldBlocks.length;
        i++
      ) {
        const [begin, end] = oldBlocks[i] as Block;
        blocks.push([begin + delta, end + delta]);
      }
    }
    this.#masked = masked;
    this.#blocks = blocks;

    // Line starts: kept up to the edit, found again in it, shifted after it.
    const keepLines = upperBound(lineStarts, prefix);
    const tailLines = upperBound(lineStarts, oldLength - suffix);
    const added: number[] = [];
    for (
      let i = text.indexOf("\n", prefix);
      i !== -1 && i < stable;
      i = text.indexOf("\n", i + 1)
    )
      added.push(i + 1);
    const lines = added.length - (tailLines - keepLines);
    replace(lineStarts, keepLines, tailLines - keepLines, added);
    if (delta)
      for (let i = keepLines + added.length; i < lineStarts.length; i++)
        (lineStarts[i] as number) += delta;
    this.#text = text;

    // Parse again from the last checkpoint that read only unchanged text.
    const unchanged = Math.min(
      prefix,
      stop,
      commonPrefix(oldMasked, masked, resume),
    );
    const keep = partition(this.#checkpoints, (c) => c.horizon < unchanged);
    const oldItemsLen = this.#items.length;
    const oldBody = this.#bodyRange;
    const { parseStart, convergedOldIndex } = this.#parse(
      keep,
      delta,
      Math.max(stop, stable),
      lines,
    );
    const newBody = this.#computeBody();
    this.#bodyRange = newBody;
    const bodyChanged =
      newBody[0] !== oldBody[0] || newBody[1] !== oldBody[1] + delta;
    const itemDelta = this.#items.length - oldItemsLen;
    if (this.#dirtyRuns) {
      this.#dirtyRuns.full = true;
    } else {
      const converged = convergedOldIndex !== -1;
      this.#dirtyRuns = {
        from: Math.min(prefix, resume, parseStart),
        toOld: converged
          ? Math.max(oldLength - suffix, stop - delta, convergedOldIndex)
          : oldLength,
        delta,
        itemDelta,
        full: bodyChanged || !converged,
      };
    }
  }

  /**
   * Parses from checkpoint `keep` (0: the start). After an edit, `stable` is
   * where the unchanged text starts, from which the parse may converge with
   * the old one, and `lines` is the change in line count.
   */
  #parse(
    keep: number,
    delta: number,
    stable: number | undefined,
    lines: number,
  ): { parseStart: number; convergedOldIndex: number } {
    const checkpoints = this.#checkpoints;
    const restart = checkpoints[keep - 1];
    const start = restart?.index ?? 0;
    const base = restart?.items ?? 0;
    const result = parse(
      this.#masked,
      this.#known,
      this.#lineStarts,
      start,
      base,
      restart?.horizon ?? 0,
      stable === undefined
        ? undefined
        : { checkpoints, from: keep, stable, delta },
    );
    this.#reparsed = result.stop - start;
    const items = this.#items;
    const parts = this.#parts;
    const added = result.items.length;
    if (result.converged === -1) {
      items.length = base;
      parts.length = base;
      for (const item of result.items) items.push(item);
      parts.length = items.length;
      checkpoints.length = keep;
      for (const c of result.checkpoints) checkpoints.push(c);
      return { parseStart: start, convergedOldIndex: -1 };
    }
    // Reuse the old parse after the checkpoint it converged at.
    const at = checkpoints[result.converged] as Checkpoint;
    const convergedOldIndex = at.index;
    replace(items, base, at.items - base, result.items);
    replace(parts, base, at.items - base, Array.from({ length: added }));
    if (delta || lines)
      for (let i = base + added; i < items.length; i++) {
        const item = items[i] as ProseItem;
        item.from += delta;
        if (item.type === "prose") item.to += delta;
        else if (item.type === "section") item.line += lines;
      }
    const offset = base + added - at.items;
    const count = result.checkpoints.length;
    replace(checkpoints, keep, result.converged + 1 - keep, result.checkpoints);
    for (let i = keep + count; i < checkpoints.length; i++) {
      const c = checkpoints[i] as Checkpoint;
      c.index += delta;
      c.items += offset;
      // The new parse may have read further than the old one had by here,
      // such as an unclosed group that now runs to the end.
      c.horizon = Math.max(c.horizon + delta, result.horizon);
    }
    return { parseStart: start, convergedOldIndex };
  }

  /** Check mode: the document body, outside which words are dropped. */
  #computeBody(): [number, number] {
    if (!this.#check) return [0, Infinity];
    let start = 0;
    let end = this.#text.length;
    const begin = /\\begin\s*\{document\}/.exec(this.#masked);
    if (begin) {
      start = begin.index + begin[0].length;
      const close = this.#masked.indexOf("\\end{document}", start);
      if (close !== -1) end = close;
    }
    return [start, end];
  }

  /** A word's parts and decoded text, cached until the word changes. */
  #wordParts(index: number, item: ProseSpan): WordParts {
    let cached = this.#parts[index];
    if (!cached) {
      const source = this.#text.slice(item.from, item.to);
      cached = this.#check
        ? splitWord(source)
        : [0, item.to - item.from, decodeLatexWord(source)];
      this.#parts[index] = cached;
    }
    return cached;
  }

  /** The words and structure, as `extractProse` returns them. */
  items(): ProseItem[] {
    const [bodyStart, bodyEnd] = this.#bodyRange;
    const out: ProseItem[] = [];
    const items = this.#items;
    for (let i = 0; i < items.length; i++) {
      const item = items[i] as ProseItem;
      if (item.type !== "prose") {
        out.push({ ...item });
        continue;
      }
      if (!this.#check) {
        out.push({ ...item });
        continue;
      }
      if (!item.preamble && (item.from < bodyStart || item.to > bodyEnd))
        continue;
      const parts = this.#wordParts(i, item);
      for (let p = 0; p < parts.length; p += 3)
        out.push({
          type: "prose",
          from: item.from + (parts[p] as number),
          to: item.from + (parts[p + 1] as number),
          role: item.role,
          preamble: item.preamble,
        });
    }
    return out;
  }

  /** The words `items` reports, as ranges and decoded text. */
  words(): ProseWords {
    const [bodyStart, bodyEnd] = this.#bodyRange;
    const items = this.#items;
    let ranges = new Uint32Array(Math.max(16, items.length * 2));
    let n = 0;
    const words: string[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i] as ProseItem;
      if (item.type !== "prose") continue;
      if (
        this.#check &&
        !item.preamble &&
        (item.from < bodyStart || item.to > bodyEnd)
      )
        continue;
      const parts = this.#wordParts(i, item);
      for (let p = 0; p < parts.length; p += 3) {
        if (n + 2 > ranges.length) {
          const grown = new Uint32Array(ranges.length * 2);
          grown.set(ranges);
          ranges = grown;
        }
        ranges[n++] = item.from + (parts[p] as number);
        ranges[n++] = item.from + (parts[p + 1] as number);
        words.push(parts[p + 2] as string);
      }
    }
    return { ranges: ranges.slice(0, n), words };
  }

  /**
   * The words and structure without copies, for word counts: whole words in
   * every mode. Valid until the next `setText`.
   * @internal
   */
  rawItems(): readonly ProseItem[] {
    return this.#items;
  }

  /**
   * Cached check-mode body range `[bodyStart, bodyEnd]`.
   * @internal
   */
  bodyRange(): readonly [number, number] {
    return this.#bodyRange;
  }

  /**
   * Cached decoded parts for one raw prose item.
   * @internal
   */
  rawWordParts(index: number, item: ProseSpan): readonly (number | string)[] {
    return this.#wordParts(index, item);
  }

  /**
   * Returns and clears the dirty range accumulated since last read.
   * @internal
   */
  consumeRunsDirty(): RunsDirty | null {
    const dirty = this.#dirtyRuns;
    this.#dirtyRuns = null;
    return dirty;
  }
}

/** A word's parts: `from, to, decoded` triples, offsets relative to the word. */
type WordParts = (number | string)[];

/** Check mode splits words on hyphens, dots and braces. */
function splitWord(source: string): WordParts {
  let simple = true;
  for (let i = 0; i < source.length; i++) {
    const c = source.charCodeAt(i);
    if (c === 92 || c === 46 || c === 45 || c === 123 || c === 125) {
      simple = false;
      break;
    }
  }
  if (simple) return [0, source.length, decodeLatexWord(source)];
  const parts: WordParts = [];
  for (const part of source.matchAll(wordParts))
    parts.push(
      part.index,
      part.index + part[0].length,
      decodeLatexWord(part[0]),
    );
  return parts;
}

/**
 * Extracts the prose of one LaTeX file: its words, each with its range in
 * `text`, and the sections, includes and document markers between them.
 * Commands, math, comments, verbatim material and non-prose macro arguments
 * are skipped. Ranges are UTF-16 offsets into `text`; a word's range covers
 * its accent commands, so `caf\'e` is one word (see `decodeLatexWord`).
 *
 * To extract the same file again after edits, keep a `ProseDocument`.
 */
export function extractProse(
  text: string,
  options: ProseOptions = {},
): ProseItem[] {
  const document = new ProseDocument(text, options);
  return options.mode === "check"
    ? document.items()
    : (document.rawItems() as ProseItem[]);
}

/**
 * The words `extractProse` reports, as ranges and decoded words, such as for
 * spell checking.
 */
export function extractWords(
  text: string,
  options: ProseOptions = {},
): ProseWords {
  return new ProseDocument(text, options).words();
}
