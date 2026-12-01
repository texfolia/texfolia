// An optimized JavaScript port of extractProse, for the benchmark. Same
// algorithm and output as test/reference/extract.ts, but with charCodeAt,
// cached character classes, Sets instead of regular expressions, a binary
// search for line numbers and no string slices on the hot path.
import { macroSignatures, type ArgumentKind, type MacroSignature } from "../../test/reference/macros.js";
import type { ProseItem, ProseOptions, ProseRole } from "../../test/reference/extract.js";
import { isSpace, maskLatexSource } from "./mask.js";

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

// `[\p{L}\p{N}]` per UTF-16 code unit: 0 unknown, 1 yes, 2 no.
const letters = new Uint8Array(65536);
const letterPattern = /[\p{L}\p{N}]/u;
function isLetter(c: number) {
  if (c < 128)
    return (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || (c >= 48 && c <= 57);
  if (c !== c) return false; // NaN: past the end.
  let known = letters[c];
  if (!known) letters[c] = known = letterPattern.test(String.fromCharCode(c)) ? 1 : 2;
  return known === 1;
}
const isAccent = (c: number) =>
  c === 39 || c === 34 || c === 96 || c === 94 || c === 126 || c === 61 || c === 46;
const isNameChar = (c: number) => (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || c === 64;

const tables = [new WeakMap<object, Map<string, readonly ArgumentKind[]>>(), new WeakMap()];
const noMacros = {};
function signatures(check: boolean, extra: Readonly<Record<string, MacroSignature>>) {
  const cache = tables[check ? 1 : 0]!;
  let result = cache.get(extra);
  if (!result) {
    result = new Map();
    for (const table of [macroSignatures, extra])
      for (const [name, signature] of Object.entries(table))
        if (check || signature.only !== "check") result.set(name, signature.arguments);
        else result.delete(name);
    cache.set(extra, result);
  }
  return result;
}

export function extractProse(text: string, { mode = "count", macros }: ProseOptions = {}): ProseItem[] {
  const source = maskLatexSource(text);
  const length = source.length;
  const check = mode === "check";
  const known = signatures(check, macros ?? noMacros);
  const items: ProseItem[] = [];
  let lineStarts: number[] | undefined;
  const lineAt = (offset: number) => {
    if (!lineStarts) {
      lineStarts = [0];
      for (let i = source.indexOf("\n"); i !== -1; i = source.indexOf("\n", i + 1)) lineStarts.push(i + 1);
    }
    let low = 0;
    let high = lineStarts.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (lineStarts[mid]! <= offset) low = mid + 1;
      else high = mid;
    }
    return low;
  };

  let bodyStart = 0;
  let bodyEnd = text.length;
  if (check) {
    const begin = /\\begin\s*\{document\}/.exec(source);
    if (begin) {
      bodyStart = begin.index + begin[0].length;
      const end = source.indexOf("\\end{document}", bodyStart);
      if (end !== -1) bodyEnd = end;
    }
  }

  let inWord = false;
  let wordRole: ProseRole = "text";
  let wordStart = 0;
  let wordEnd = 0;
  let preamble = false;

  function endWord() {
    if (!inWord) return;
    inWord = false;
    if (!check) {
      items.push({ type: "prose", from: wordStart, to: wordEnd, role: wordRole, preamble });
      return;
    }
    if (!preamble && (wordStart < bodyStart || wordEnd > bodyEnd)) return;
    let simple = true;
    for (let i = wordStart; i < wordEnd; i++) {
      const c = text.charCodeAt(i);
      if (c === 92 || c === 46 || c === 45 || c === 123 || c === 125) {
        simple = false;
        break;
      }
    }
    if (simple) {
      items.push({ type: "prose", from: wordStart, to: wordEnd, role: wordRole, preamble });
      return;
    }
    for (const part of text.slice(wordStart, wordEnd).matchAll(wordParts)) {
      const from = wordStart + part.index;
      items.push({ type: "prose", from, to: from + part[0].length, role: wordRole, preamble });
    }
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
    return index;
  }
  /** The end of the group opened at `start` (to the end if unclosed), or -1. */
  let unclosed = false;
  function groupEnd(start: number, open = 123, close = 125) {
    if (source.charCodeAt(start) !== open) return -1;
    unclosed = false;
    let depth = 1;
    for (let index = start + 1; index < length; index++) {
      const c = source.charCodeAt(index);
      if (c === 92) index++;
      else if (c === open) depth++;
      else if (c === close && --depth === 0) return index + 1;
    }
    unclosed = true;
    return length;
  }
  /** The text of the group `groupEnd` just scanned. */
  const groupText = (start: number, end: number, open = unclosed) =>
    source.slice(start + 1, open ? end : end - 1);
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
  function skipTo(index: number, end: string) {
    const found = source.indexOf(end, index);
    return found === -1 ? length : found + end.length;
  }
  function skipInlineMath(index: number) {
    for (; index < length; index++) {
      const c = source.charCodeAt(index);
      if (c === 92) index++;
      else if (c === 36) return index + 1;
    }
    return length;
  }

  function run(start: number, role: ProseRole, nested: boolean, end = length): number {
    let index = start;
    while (index < end) {
      const c = source.charCodeAt(index);
      if (isLetter(c)) {
        if (!inWord) {
          wordRole = role;
          wordStart = index;
          inWord = true;
        }
        wordEnd = ++index;
        continue;
      }
      if (inWord && (c === 39 || c === 0x2019 || c === 46 || c === 45) && isLetter(source.charCodeAt(index + 1))) {
        index++;
        continue;
      }
      if (c === 123) {
        index = run(index + 1, role, true, end);
        continue;
      }
      if (c === 125) {
        if (nested) return index + 1;
        endWord();
        index++;
        continue;
      }
      if (c === 36) {
        endWord();
        index = source.charCodeAt(index + 1) === 36 ? skipTo(index + 2, "$$") : skipInlineMath(index + 1);
        continue;
      }
      if (c !== 92) {
        endWord();
        index++;
        continue;
      }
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
      // /^[a-zA-Z@]+/ on the next 39 characters.
      let stop = index + 1;
      const limit = Math.min(index + 40, length);
      while (stop < limit && isNameChar(source.charCodeAt(stop))) stop++;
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
    return index;
  }

  function nestedRun(start: number, role: ProseRole, end: number) {
    const after = run(start, role, true, end);
    endWord();
    return after;
  }

  function command(name: string, at: number, index: number, role: ProseRole, end: number): number {
    const first = name.charCodeAt(0);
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
        const found = source.indexOf(`\\end{${environment}}`, close);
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
        line: lineAt(index),
        title:
          raw
            .replace(/\\[a-zA-Z]+\*?\s*/g, "")
            .replace(/[{}$]/g, "")
            .replace(/\s+/g, " ")
            .trim() || name,
      });
      return nestedRun(start + 1, role === "uncounted" ? role : "headers", end);
    }
    if (first === 105 /* i */ || first === 115 /* s */) {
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
          if (stop > start) target = source.slice(start, stop);
        }
        const trimmed = target?.trim();
        if (trimmed) items.push({ type: "include", from: at, target: trimmed });
        return close !== -1 ? close : start + (target?.length ?? 0);
      }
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
      const body = source.indexOf("{", index);
      if (body === -1) return end;
      return groupEnd(body);
    }
    const kinds = known.get(name);
    if (kinds) return skipSignature(index, kinds, role, end);
    return index;
  }
  run(0, "text", false);
  return items;
}

/** Words as ranges and decoded text, like the WebAssembly `extractWords`. */
export { decodeLatexWord } from "./accents.js";
