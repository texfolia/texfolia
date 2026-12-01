import {
  type ArgumentKind,
  type MacroSignature,
  macroSignatures,
} from "./macros.js";
import { maskLatexSource } from "./mask.js";
import { scanBalanced, skipSpace } from "./scan.js";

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

const sectionLevels = [
  "part",
  "chapter",
  "section",
  "subsection",
  "subsubsection",
  "paragraph",
  "subparagraph",
];

const mathEnvironments =
  /^(?:equation|align|alignat|flalign|gather|multline|eqnarray|displaymath|math|split|dmath|dgroup)\*?$/;
const ignoredEnvironments =
  /^(?:verbatim|Verbatim|lstlisting|minted|comment|tikzpicture|pgfpicture|picture|filecontents|thebibliography)\*?$/;
// Like texcount, float and table bodies are not counted, but captions and
// footnotes inside them are.
const uncountedBodies =
  /^(?:figure|table|wrapfigure|wraptable|sidewaysfigure|sidewaystable|tabular|tabularx|tabulary|array|longtable|tabu|supertabular|xtabular)\*?$/;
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
const captionMacros = /^(?:caption|footnote|footnotetext|marginpar)$/;
const citeMacro = /^(?:[a-z]*cite[a-z]*|nocite)$/i;
const accents = /^['"`^~=.]$/;
const wordCharacter = /[\p{L}\p{N}]/u;
// Parts of a word to check: split on hyphens, dots and braces, but not within
// accent commands.
const wordParts = /(?:\\[^a-zA-Z]\s*(?:\{[^{}]*\})?|[^.{}-])+/gu;

const group = (source: string, start: number, open = "{", close = "}") =>
  scanBalanced(source, start, open, close, true);

/** The macro signatures that apply in `mode`, keyed by macro name. */
function signatures(
  mode: ProseMode,
  extra: Readonly<Record<string, MacroSignature>>,
) {
  const result = new Map<string, readonly ArgumentKind[]>();
  for (const table of [macroSignatures, extra])
    for (const [name, signature] of Object.entries(table))
      if (mode === "check" || signature.only !== "check")
        result.set(name, signature.arguments);
      else result.delete(name);
  return result;
}

/**
 * Extracts the prose of one LaTeX file: its words, each with its range in
 * `text`, and the sections, includes and document markers between them.
 * Commands, math, comments, verbatim material and non-prose macro arguments
 * are skipped. Ranges are UTF-16 offsets into `text`; a word's range covers
 * its accent commands, so `caf\'e` is one word (see `decodeLatexWord`).
 */
export function extractProse(
  text: string,
  { mode = "count", macros = {} }: ProseOptions = {},
): ProseItem[] {
  const source = maskLatexSource(text);
  const known = signatures(mode, macros);
  const items: ProseItem[] = [];
  const lineStarts = [0];
  for (let i = source.indexOf("\n"); i !== -1; i = source.indexOf("\n", i + 1))
    lineStarts.push(i + 1);
  const lineAt = (offset: number) => {
    let line = 0;
    while ((lineStarts[line + 1] ?? Infinity) <= offset) line++;
    return line + 1;
  };

  // In check mode, words outside the document body are dropped.
  let bodyStart = 0;
  let bodyEnd = text.length;
  if (mode === "check") {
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
    const span = {
      type: "prose" as const,
      from: wordStart,
      to: wordEnd,
      role: wordRole,
      preamble,
    };
    if (mode === "count") {
      items.push(span);
      return;
    }
    if (!preamble && (span.from < bodyStart || span.to > bodyEnd)) return;
    for (const part of text.slice(span.from, span.to).matchAll(wordParts)) {
      const from = span.from + part.index;
      items.push({ ...span, from, to: from + part[0].length });
    }
  }
  /** Adds `from`..`to` to the current word. */
  function letter(role: ProseRole, from: number, to: number) {
    if (!inWord) {
      wordRole = role;
      wordStart = from;
    }
    wordEnd = to;
    inWord = true;
  }

  function skipOptional(index: number) {
    let next = skipSpace(source, index);
    while (source[next] === "[") {
      next = skipSpace(source, group(source, next, "[", "]")?.end ?? next + 1);
    }
    return next;
  }
  function skipArguments(index: number, count: number) {
    let next = skipOptional(index);
    for (let n = 0; n < count; n++) {
      const value = group(source, next);
      if (!value) break;
      next = skipOptional(value.end);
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
        if (source[next] !== "{") break;
        next = skipOptional(run(next + 1, role, true, end));
        continue;
      }
      const value = group(source, next);
      if (!value) break;
      next = skipOptional(value.end);
    }
    return next;
  }
  function skipTo(index: number, end: string) {
    const found = source.indexOf(end, index);
    return found === -1 ? source.length : found + end.length;
  }

  /** Parses from `start` as `role`; returns after the matching `}` if nested. */
  function run(
    start: number,
    role: ProseRole,
    nested: boolean,
    end = source.length,
  ) {
    let index = start;
    while (index < end) {
      const char = source[index] ?? "";
      if (wordCharacter.test(char)) {
        letter(role, index, index + 1);
        index++;
        continue;
      }
      if (
        inWord &&
        /['’.-]/.test(char) &&
        wordCharacter.test(source[index + 1] ?? "")
      ) {
        index++;
        continue;
      }
      if (char === "{") {
        index = run(index + 1, role, true, end);
        continue;
      }
      if (char === "}") {
        if (nested) return index + 1;
        endWord();
        index++;
        continue;
      }
      if (char === "$") {
        endWord();
        index =
          source[index + 1] === "$"
            ? skipTo(index + 2, "$$")
            : skipInlineMath(index + 1);
        continue;
      }
      if (char !== "\\") {
        endWord();
        index++;
        continue;
      }
      const next = source[index + 1] ?? "";
      if (accents.test(next)) {
        // \'e and \"{o} are part of the surrounding word.
        const after = source[index + 2] ?? "";
        if (after === "{" || wordCharacter.test(after)) {
          const start = index;
          index =
            after === "{" ? (group(source, index + 2)?.end ?? end) : index + 3;
          letter(role, start, index);
          continue;
        }
      }
      endWord();
      if (next === "(") {
        index = skipTo(index + 2, "\\)");
        continue;
      }
      if (next === "[") {
        index = skipTo(index + 2, "\\]");
        continue;
      }
      const name = /^[a-zA-Z@]+/.exec(source.slice(index + 1, index + 40))?.[0];
      if (!name) {
        // Skip \\[2pt] spacing along with the line break.
        index = next === "\\" ? skipOptional(index + 2) : index + 2;
        continue;
      }
      const at = index;
      index += name.length + 1;
      if (source[index] === "*") index++;
      index = command(name, at, index, role, end);
    }
    endWord();
    return index;
  }

  /** Parses one argument as a different role, keeping words from spanning it. */
  function nestedRun(start: number, role: ProseRole, end: number) {
    const after = run(start, role, true, end);
    endWord();
    return after;
  }

  function skipInlineMath(index: number) {
    for (; index < source.length; index++) {
      if (source[index] === "\\") index++;
      else if (source[index] === "$") return index + 1;
    }
    return source.length;
  }

  /** Handles the command at `at`, whose arguments start at `index`. */
  function command(
    name: string,
    at: number,
    index: number,
    role: ProseRole,
    end: number,
  ) {
    if (name === "begin" || name === "end") {
      const value = group(source, skipSpace(source, index));
      if (!value) return index;
      const environment = value.text.trim();
      if (environment === "document") {
        items.push({ type: "document", from: at, open: name === "begin" });
        return value.end;
      }
      if (name === "end") return value.end;
      if (
        mathEnvironments.test(environment) ||
        ignoredEnvironments.test(environment)
      )
        return skipTo(value.end, `\\end{${environment}}`);
      if (uncountedBodies.test(environment)) {
        const close = source.indexOf(`\\end{${environment}}`, value.end);
        const bodyEnd = close === -1 ? end : Math.min(close, end);
        run(
          skipArguments(value.end, bodyArguments[environment] ?? 0),
          "uncounted",
          false,
          bodyEnd,
        );
        return bodyEnd;
      }
      // texcount counts the abstract's implicit heading as one header word.
      if (environment === "abstract")
        items.push({ type: "heading", from: at, title: "Abstract" });
      return skipArguments(value.end, environmentArguments[environment] ?? 0);
    }
    const level = sectionLevels.indexOf(name);
    if (level !== -1) {
      const short = group(source, skipSpace(source, index), "[", "]");
      const start = skipSpace(source, short?.end ?? index);
      const title = group(source, start);
      if (!title) return index;
      items.push({
        type: "section",
        from: at,
        level,
        line: lineAt(index),
        title:
          (short?.text ?? title.text)
            .replace(/\\[a-zA-Z]+\*?\s*/g, "")
            .replace(/[{}$]/g, "")
            .replace(/\s+/g, " ")
            .trim() || name,
      });
      return nestedRun(start + 1, role === "uncounted" ? role : "headers", end);
    }
    if (name === "input" || name === "include" || name === "subfile") {
      const start = skipSpace(source, index);
      const value = group(source, start);
      const target =
        value?.text ??
        (name === "input"
          ? /^[^\s%{}\\]+/.exec(source.slice(start))?.[0]
          : undefined);
      if (target?.trim())
        items.push({ type: "include", from: at, target: target.trim() });
      return value?.end ?? start + (target?.length ?? 0);
    }
    if (captionMacros.test(name)) {
      const start = skipOptional(index);
      if (source[start] !== "{") return start;
      return nestedRun(start + 1, "captions", end);
    }
    if (name === "title") {
      const start = skipOptional(index);
      if (source[start] !== "{") return start;
      preamble = true;
      const after = nestedRun(start + 1, "headers", end);
      preamble = false;
      return after;
    }
    if (citeMacro.test(name)) return skipArguments(index, 1);
    if (name === "def") {
      const body = source.indexOf("{", index);
      return body === -1 ? end : (group(source, body)?.end ?? end);
    }
    const kinds = known.get(name);
    if (kinds) return skipSignature(index, kinds, role, end);
    // Unknown macros: drop the name and read their arguments as prose.
    return index;
  }

  run(0, "text", false);
  return items;
}
