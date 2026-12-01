// An optimized JavaScript port of maskLatexSource, for the benchmark: one
// pass with charCodeAt instead of a regular expression with backtracking.

const LF = 10;
const CR = 13;
const literals = ["verbatim*", "verbatim", "lstlisting", "minted", "Verbatim"];

/** `\s` in a JavaScript regular expression. */
export function isSpace(c: number) {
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

const isWord = (c: number) =>
  (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95;

/** The end of `\verb` with its delimiter at `at`, or -1. */
function verbEnd(text: string, at: number) {
  if (at >= text.length) return -1;
  const delimiter = text.charCodeAt(at);
  if (isWord(delimiter) || isSpace(delimiter)) return -1;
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

export function maskLatexSource(text: string): string {
  const n = text.length;
  let out = "";
  let last = 0;
  let index = 0;
  while (index < n) {
    const c = text.charCodeAt(index);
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
    if (c !== 92 /* \ */) {
      index++;
      continue;
    }
    if (text.startsWith("verb", index + 1)) {
      const after = index + 5;
      let end = -1;
      if (text.charCodeAt(after) === 42 /* * */) end = verbEnd(text, after + 1);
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
        (l) => text.startsWith(l, name) && text.charCodeAt(name + l.length) === 125,
      );
      if (literal) {
        const body = name + literal.length + 1;
        const found = text.indexOf(`\\end{${literal}}`, body);
        const end = found === -1 ? n : found;
        out += text.slice(last, body) + blank(text, body, end);
        last = index = end;
        continue;
      }
    }
    const next = text.charCodeAt(index + 1);
    index += next === 92 || next === 37 ? 2 : 1;
  }
  return last === 0 ? text : out + text.slice(last);
}
