const LF = 10;
const CR = 13;
const BACKSLASH = 92;

const pattern =
  /\\verb\*?(?<delimiter>[^\w\s])[^\n]*?\k<delimiter>|\\begin\{(?<literal>verbatim\*?|lstlisting|minted|Verbatim)\}[\s\S]*?(?=\\end\{\k<literal>\}|$)|\\[\\%]|%[^\r\n]*/g;

/** A verbatim environment: from its `\begin` to where its `\end` starts. */
export type Block = [begin: number, end: number];

/**
 * Blanks out comments and verbatim material (`\verb`, `verbatim`,
 * `lstlisting`, `minted`, `Verbatim`) with spaces, keeping every offset and
 * line break, so later scans can't match inside them. `\\` and `\%` are kept.
 */
export function maskLatexSource(text: string): string {
  return maskWithBlocks(text, []);
}

/** `maskLatexSource`, recording the verbatim environments it blanks. */
export function maskWithBlocks(text: string, blocks: Block[]): string {
  return text.replace(
    pattern,
    (
      match: string,
      _delimiter: string | undefined,
      literal: string | undefined,
      offset: number,
    ) => {
      if (literal) {
        blocks.push([offset, offset + match.length]);
        return (
          match.slice(0, literal.length + 8) +
          match.slice(literal.length + 8).replace(/[^\r\n]/g, " ")
        );
      }
      return match === "\\\\" || match === "\\%"
        ? match
        : match.replace(/[^\r\n]/g, " ");
    },
  );
}

/** `\s` in a regular expression. */
export function isSpace(c: number): boolean {
  return (
    (c >= 9 && c <= 13) ||
    c === 32 ||
    c === 0xa0 ||
    c === 0x1680 ||
    (c >= 0x2000 && c <= 0x200a) ||
    c === 0x2028 ||
    c === 0x2029 ||
    c === 0x202f ||
    c === 0x205f ||
    c === 0x3000 ||
    c === 0xfeff
  );
}

const isWordCharacter = (c: number) =>
  (c >= 48 && c <= 57) ||
  (c >= 65 && c <= 90) ||
  (c >= 97 && c <= 122) ||
  c === 95;
const literals = ["verbatim*", "verbatim", "lstlisting", "minted", "Verbatim"];

/** The end of a `\verb` whose delimiter is at `at`, or -1. */
function verbEnd(text: string, at: number) {
  if (at >= text.length) return -1;
  const delimiter = text.charCodeAt(at);
  if (isWordCharacter(delimiter) || isSpace(delimiter)) return -1;
  for (let i = at + 1; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === delimiter) return i + 1;
    if (c === LF) return -1;
  }
  return -1;
}

/** `text` from `from` to `to` with everything but line breaks blanked. */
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

/**
 * Masks `text` as `maskWithBlocks` does, but from `index`, which must be
 * between matches, and only up to the first line start for which `stop` is
 * true. Returns the masked text from `index` and where it stopped.
 */
export function maskFrom(
  text: string,
  index: number,
  blocks: Block[],
  stop: (index: number) => boolean,
): { masked: string; stop: number } {
  const n = text.length;
  let out = "";
  let last = index;
  while (index < n) {
    const c = text.charCodeAt(index);
    if (c === LF) {
      index++;
      if (stop(index))
        return { masked: out + text.slice(last, index), stop: index };
      continue;
    }
    if (c === 37 /* % */) {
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
    if (c !== BACKSLASH) {
      index++;
      continue;
    }
    if (text.startsWith("verb", index + 1)) {
      // `\*?` is greedy: a starred \verb* is tried first.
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
      const literal = literals.find(
        (l) =>
          text.startsWith(l, name) && text.charCodeAt(name + l.length) === 125,
      );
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
    index += next === BACKSLASH || next === 37 ? 2 : 1;
  }
  return { masked: out + text.slice(last), stop: n };
}
