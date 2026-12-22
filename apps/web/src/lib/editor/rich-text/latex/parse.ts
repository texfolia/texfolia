import type { Mark, Node as ProseMirrorNode, Schema } from "@tiptap/pm/model";

import { SourceWriter } from "../source-map";
import { type LatexInlineKind, latexSchema, type RawBlockKind } from "./schema";
import {
  blockSource,
  latexBlockSeparator,
  serializeLatex,
  unescapeUrl,
  writeInline,
} from "./serialize";

/**
 * Parses LaTeX source into the visual schema. The result always serializes
 * back to exactly the same source: each block and inline group is checked,
 * and anything that does not round-trip becomes a raw node holding its text.
 */

const mathEnvironments = new Set(
  ["equation", "align", "gather", "multline", "flalign", "alignat", "eqnarray"]
    .flatMap((name) => [name, `${name}*`])
    .concat(["displaymath", "math"]),
);
const listEnvironments = new Set(["itemize", "enumerate", "description"]);
const textEnvironments = new Set([
  "quote",
  "quotation",
  "verse",
  "abstract",
  "center",
  "flushleft",
  "flushright",
]);
const verbatimEnvironments = new Set([
  "verbatim",
  "verbatim*",
  "Verbatim",
  "lstlisting",
  "minted",
  "comment",
  "filecontents",
  "filecontents*",
]);
const figureEnvironments = new Set([
  "figure",
  "figure*",
  "wrapfigure",
  "SCfigure",
]);
const tableEnvironments = new Set(["table", "table*", "longtable", "tabular"]);

const headingCommand =
  /^\\(part|chapter|section|subsection|subsubsection|paragraph|subparagraph)(?![A-Za-z@])(\*?)/;
const markCommands: Record<string, string> = {
  textbf: "bold",
  textit: "italic",
  emph: "italic",
  texttt: "code",
};
const textMacros: Record<string, string> = {
  "\\textbackslash{}": "\\",
  "\\textasciicircum{}": "^",
  "\\textasciitilde{}": "~",
};
const citeCommand = /^(?:[A-Za-z]*cite[A-Za-z]*|Cite[A-Za-z]*)$/;
const refCommand =
  /^(?:ref|eqref|autoref|cref|Cref|crefrange|pageref|nameref|vref|label)$/;
const accents = new Set(["'", '"', "^", "`", "~", "=", "."]);

/** Replaces comments with spaces, so searches skip them. */
export function maskComments(source: string) {
  return source.replaceAll(/(?<!\\)(?:\\\\)*%[^\n]*/g, (comment) => {
    const percent = comment.indexOf("%");
    return comment.slice(0, percent) + " ".repeat(comment.length - percent);
  });
}

/** The index after the brace that closes the one at `start`, or -1. */
export function groupEnd(source: string, start: number, open = "{") {
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  for (let index = start; index < source.length; index++) {
    const char = source[index];
    if (char === "\\") {
      index++;
      continue;
    }
    if (char === "%") {
      const newline = source.indexOf("\n", index);
      if (newline === -1) return -1;
      index = newline;
      continue;
    }
    if (open === "[") {
      if (char === "{") {
        const end = groupEnd(source, index);
        if (end < 0) return -1;
        index = end - 1;
        continue;
      }
      if (char === "]" && index > start) return index + 1;
      if (char === "[" && index > start) return -1;
      continue;
    }
    if (char === open) depth++;
    else if (char === close && --depth === 0) return index + 1;
  }
  return -1;
}

/** The index after `\end{name}` matching the `\begin{name}` at `start`. */
export function environmentEnd(
  source: string,
  masked: string,
  start: number,
  name: string,
) {
  const end = `\\end{${name}}`;
  if (verbatimEnvironments.has(name)) {
    const at = source.indexOf(end, start);
    return at === -1 ? -1 : at + end.length;
  }
  const pattern = /\\(begin|end)\s*\{([^{}]*)\}/g;
  pattern.lastIndex = start;
  let depth = 0;
  for (let match = pattern.exec(masked); match; match = pattern.exec(masked)) {
    if (match[2] !== name) continue;
    if (match[1] === "begin") depth++;
    else if (--depth === 0) return match.index + match[0].length;
  }
  return -1;
}

function lineEnd(source: string, index: number, to = source.length) {
  const newline = source.indexOf("\n", index);
  return newline === -1 || newline > to ? to : newline;
}

function whitespaceEnd(source: string, index: number, to: number) {
  while (index < to && /\s/.test(source[index] ?? "")) index++;
  return index;
}

/** The math a raw source holds, for rendering. */
export function mathParts(raw: string) {
  const trimmed = raw.trim();
  const environment = /^\\begin\{([^{}]+)\}/.exec(trimmed)?.[1];
  if (environment) {
    if (environment === "displaymath" || environment === "math")
      return {
        tex: trimmed
          .replace(/^\\begin\{[^{}]+\}/, "")
          .replace(/\\end\{[^{}]+\}$/, ""),
        displayMode: environment === "displaymath",
      };
    return { tex: trimmed, displayMode: true, environment };
  }
  for (const [open, close, displayMode] of [
    ["$$", "$$", true],
    ["\\[", "\\]", true],
    ["\\(", "\\)", false],
    ["$", "$", false],
  ] as const)
    if (trimmed.startsWith(open) && trimmed.endsWith(close))
      return {
        tex: trimmed.slice(open.length, trimmed.length - close.length),
        displayMode,
      };
  return { tex: trimmed, displayMode: false };
}

class Parser {
  readonly masked: string;
  constructor(
    readonly source: string,
    readonly schema: Schema,
  ) {
    this.masked = maskComments(source);
  }

  atom(kind: LatexInlineKind, raw: string) {
    return this.schema.nodes.latex!.create({ kind, raw });
  }

  raw(raw: string, kind: RawBlockKind, gap = "") {
    return this.schema.nodes.rawBlock!.create({ raw, kind, gap });
  }

  emptyParagraph(gap = "") {
    return this.schema.nodes.paragraph!.create({ gap });
  }

  /** Checks a block against its source, or keeps the source raw. */
  checked(node: ProseMirrorNode, from: number, to: number, kind: RawBlockKind) {
    const source = this.source.slice(from, to);
    try {
      if (blockSource(node) === source) return node;
    } catch {
      // A node the schema rejects stays raw.
    }
    return this.raw(source, kind);
  }

  /** The blocks of `from`–`to`, which starts with a non-space character. */
  blocks(from: number, to: number): ProseMirrorNode[] {
    const blocks: ProseMirrorNode[] = [];
    let index = from;
    while (index < to) {
      const [end, node] = this.block(index, to);
      const next = whitespaceEnd(this.source, end, to);
      blocks.push(
        node.type.create(
          { ...node.attrs, gap: this.source.slice(end, next) },
          node.content,
          node.marks,
        ),
      );
      index = next;
    }
    return blocks;
  }

  /** Blocks for a body that may be empty or start with spaces. */
  body(from: number, to: number) {
    if (whitespaceEnd(this.source, from, to) !== from)
      throw new Error("A body starts at its first character.");
    return from < to ? this.blocks(from, to) : [this.emptyParagraph()];
  }

  block(index: number, to: number): [number, ProseMirrorNode] {
    const source = this.source;
    const masked = this.masked;
    if (source[index] === "%") {
      let end = lineEnd(source, index, to);
      for (;;) {
        const next = whitespaceEnd(source, end, to);
        if (
          source[next] !== "%" ||
          source.slice(end, next).split("\n").length > 2
        )
          break;
        end = lineEnd(source, next, to);
      }
      return [end, this.raw(source.slice(index, end), "comment")];
    }
    const begin = /^\\begin\s*\{([^{}]+)\}/.exec(
      masked.slice(index, index + 200),
    );
    if (begin) {
      const name = begin[1] ?? "";
      const close = environmentEnd(source, masked, index, name);
      // An environment that is never closed: only its line stays raw.
      if (close < 0 || close > to) {
        const end = lineEnd(source, index, to);
        return [end, this.raw(source.slice(index, end), "environment")];
      }
      const end = lineEnd(source, close, to);
      const rest = source.slice(close, end);
      const blockEnd = rest.trim() ? end : close;
      if (listEnvironments.has(name))
        return [blockEnd, this.list(index, blockEnd, name, begin[0].length)];
      if (textEnvironments.has(name))
        return [
          blockEnd,
          this.environment(index, blockEnd, name, begin[0].length),
        ];
      if (mathEnvironments.has(name) && !rest.trim())
        return [
          close,
          this.schema.nodes.mathBlock!.create({
            raw: source.slice(index, close),
          }),
        ];
      const kind: RawBlockKind = figureEnvironments.has(name)
        ? "figure"
        : tableEnvironments.has(name)
          ? "table"
          : "environment";
      return [blockEnd, this.raw(source.slice(index, blockEnd), kind)];
    }
    for (const [open, close] of [
      ["\\[", "\\]"],
      ["$$", "$$"],
    ] as const) {
      if (!source.startsWith(open, index)) continue;
      const at = masked.indexOf(close, index + open.length);
      if (at === -1 || at > to) break;
      const end = at + close.length;
      if (source.slice(end, lineEnd(source, end, to)).trim()) break;
      return [
        end,
        this.schema.nodes.mathBlock!.create({ raw: source.slice(index, end) }),
      ];
    }
    const heading = this.heading(index, to);
    if (heading) return heading;
    return this.paragraph(index, to);
  }

  heading(index: number, to: number): [number, ProseMirrorNode] | null {
    const source = this.source;
    const match = headingCommand.exec(source.slice(index, index + 32));
    if (!match) return null;
    let cursor = index + match[0].length;
    let short = "";
    if (source[cursor] === "[") {
      const end = groupEnd(source, cursor, "[");
      if (end < 0) return null;
      short = source.slice(cursor, end);
      cursor = end;
    }
    if (source[cursor] !== "{") return null;
    const titleEnd = groupEnd(source, cursor);
    if (titleEnd < 0 || titleEnd > to) return null;
    const end = lineEnd(source, titleEnd, to);
    const suffix = source.slice(titleEnd, end);
    // Only labels and comments may follow, or the line is a run-in paragraph.
    if (!/^(?:\s*(?:\\label\{[^{}\n]*\}|%.*))*\s*$/.test(suffix)) return null;
    const node = this.schema.nodes.heading!.create(
      { command: match[1], star: match[2], short, suffix },
      this.inline(cursor + 1, titleEnd - 1),
    );
    return [end, this.checked(node, index, end, "command")];
  }

  /** Whether a line starting at `index` begins its own block. */
  startsBlock(index: number) {
    const source = this.source;
    return (
      /^\\(?:begin|end)\s*\{/.test(this.masked.slice(index, index + 8)) ||
      source.startsWith("\\[", index) ||
      source.startsWith("$$", index) ||
      headingCommand.test(source.slice(index, index + 32))
    );
  }

  paragraph(index: number, to: number): [number, ProseMirrorNode] {
    const source = this.source;
    const masked = this.masked;
    let end = lineEnd(source, index, to);
    let depth = 0;
    const count = (from: number, until: number) => {
      for (let at = from; at < until; at++) {
        const char = masked[at];
        if (char === "\\") at++;
        else if (char === "{") depth++;
        else if (char === "}") depth = Math.max(0, depth - 1);
      }
    };
    count(index, end);
    while (end < to) {
      const next = lineEnd(source, end + 1, to);
      const line = source.slice(end + 1, next);
      const start = end + 1 + (line.length - line.trimStart().length);
      if (depth === 0 && (!line.trim() || this.startsBlock(start))) break;
      count(end + 1, next);
      end = next;
    }
    const content = this.inline(index, end);
    const plain = content.every(
      (node) =>
        node.type.name === "latex" &&
        ["raw", "comment", "newline", "linebreak"].includes(
          String(node.attrs.kind),
        ),
    );
    if (plain && content.length)
      return [end, this.raw(source.slice(index, end), "command")];
    const node = this.schema.nodes.paragraph!.create({}, content);
    return [end, this.checked(node, index, end, "source")];
  }

  list(from: number, to: number, name: string, beginLength: number) {
    const source = this.source;
    const masked = this.masked;
    let openEnd = from + beginLength;
    if (source[openEnd] === "[") {
      const end = groupEnd(source, openEnd, "[");
      if (end > 0) openEnd = end;
    }
    const closeStart = masked.lastIndexOf(`\\end{${name}}`, to);
    const items: number[] = [];
    const pattern = /\\(begin|end)\s*\{[^{}]*\}|\\item(?![A-Za-z@])|\\.|[{}]/g;
    pattern.lastIndex = openEnd;
    let depth = 0;
    for (
      let match = pattern.exec(masked);
      match;
      match = pattern.exec(masked)
    ) {
      if (match.index >= closeStart) break;
      const token = match[0];
      if (token === "{" || match[1] === "begin") depth++;
      else if (token === "}" || match[1] === "end") depth--;
      else if (token === "\\item" && depth === 0) items.push(match.index);
    }
    const first = items[0];
    if (first === undefined || source.slice(openEnd, first).trim())
      return this.raw(source.slice(from, to), "environment");
    const itemNodes = items.map((start, index) => {
      let cursor = start + "\\item".length;
      if (source[cursor] === "[") {
        const end = groupEnd(source, cursor, "[");
        if (end > 0) cursor = end;
      }
      const bodyEnd = items[index + 1] ?? closeStart;
      const bodyStart = whitespaceEnd(source, cursor, bodyEnd);
      return this.schema.nodes.item!.create(
        { prefix: source.slice(start, bodyStart) },
        this.body(bodyStart, bodyEnd),
      );
    });
    const node = this.schema.nodes.list!.create(
      {
        environment: name,
        open: source.slice(from, first),
        close: source.slice(closeStart, to),
      },
      itemNodes,
    );
    return this.checked(node, from, to, "environment");
  }

  environment(from: number, to: number, name: string, beginLength: number) {
    const source = this.source;
    const closeStart = this.masked.lastIndexOf(`\\end{${name}}`, to);
    const bodyStart = whitespaceEnd(source, from + beginLength, closeStart);
    const node = this.schema.nodes.environment!.create(
      {
        name,
        open: source.slice(from, bodyStart),
        close: source.slice(closeStart, to),
      },
      this.body(bodyStart, closeStart),
    );
    return this.checked(node, from, to, "environment");
  }

  /** Inline content of `from`–`to`, with no marks from around it. */
  inline(from: number, to: number): ProseMirrorNode[] {
    const source = this.source;
    const nodes: ProseMirrorNode[] = [];
    let text = "";
    const flush = () => {
      if (text) nodes.push(this.schema.text(text));
      text = "";
    };
    const push = (node: ProseMirrorNode | ProseMirrorNode[]) => {
      flush();
      if (Array.isArray(node)) nodes.push(...node);
      else nodes.push(node);
    };
    let index = from;
    while (index < to) {
      const char = source[index] ?? "";
      if (char === "\\") {
        const [end, node] = this.command(index, to);
        if (typeof node === "string") text += node;
        else push(node);
        index = end;
        continue;
      }
      if (char === "$") {
        const display = source[index + 1] === "$";
        const close = display ? "$$" : "$";
        let at = index + close.length;
        let found = -1;
        while (at < to) {
          if (source[at] === "\\") {
            at += 2;
            continue;
          }
          if (source.startsWith(close, at)) {
            found = at;
            break;
          }
          if (!display && source[at] === "\n" && source[at + 1] === "\n") break;
          at++;
        }
        if (found < 0 || found + close.length > to) {
          push(this.atom("raw", close));
          index += close.length;
        } else {
          const end = found + close.length;
          push(this.atom("math", source.slice(index, end)));
          index = end;
        }
        continue;
      }
      if (char === "%") {
        const end = lineEnd(source, index, to);
        push(this.atom("comment", source.slice(index, end)));
        index = end;
        continue;
      }
      if (char === "{") {
        const end = groupEnd(source, index);
        const stop = end < 0 || end > to ? index + 1 : end;
        push(this.atom("raw", source.slice(index, stop)));
        index = stop;
        continue;
      }
      if (char === "\n" || (char === "\r" && source[index + 1] === "\n")) {
        let end = index + (char === "\r" ? 2 : 1);
        while (end < to && (source[end] === " " || source[end] === "\t")) end++;
        push(this.atom("newline", source.slice(index, end)));
        index = end;
        continue;
      }
      if (char === "~") {
        text += " ";
        index++;
        continue;
      }
      if ("}&#^_ ".includes(char)) {
        push(this.atom("raw", char));
        index++;
        continue;
      }
      text += char;
      index++;
    }
    flush();
    return nodes;
  }

  /** A command at `index`: text it stands for, or nodes. */
  command(
    index: number,
    to: number,
  ): [number, string | ProseMirrorNode | ProseMirrorNode[]] {
    const source = this.source;
    const next = source[index + 1] ?? "";
    if (!next || index + 1 >= to) return [index + 1, this.atom("raw", "\\")];
    if ("%$&#_{}".includes(next)) return [index + 2, next];
    for (const [macro, value] of Object.entries(textMacros))
      if (source.startsWith(macro, index) && index + macro.length <= to)
        return [index + macro.length, value];
    if (next === "\\") {
      let end = index + 2;
      if (source[end] === "*") end++;
      if (source[end] === "[") {
        const close = groupEnd(source, end, "[");
        if (close > 0 && close <= to) end = close;
      }
      return [end, this.atom("linebreak", source.slice(index, end))];
    }
    if (next === "(" || next === "[") {
      const close = next === "(" ? "\\)" : "\\]";
      const at = this.masked.indexOf(close, index + 2);
      if (at === -1 || at + 2 > to)
        return [index + 2, this.atom("raw", source.slice(index, index + 2))];
      return [at + 2, this.atom("math", source.slice(index, at + 2))];
    }
    if (!/[A-Za-z@]/.test(next)) {
      // A control symbol, with the letter or group an accent applies to.
      let end = index + 2;
      if (accents.has(next)) {
        if (source[end] === "{") {
          const close = groupEnd(source, end);
          if (close > 0 && close <= to) end = close;
        } else if (/[A-Za-z]/.test(source[end] ?? "") && end < to) end++;
      }
      return [end, this.atom("raw", source.slice(index, end))];
    }
    let cursor = index + 1;
    while (cursor < to && /[A-Za-z@]/.test(source[cursor] ?? "")) cursor++;
    const name = source.slice(index + 1, cursor);
    if (name === "verb") {
      let end = cursor;
      if (source[end] === "*") end++;
      const delimiter = source[end];
      const close = delimiter ? source.indexOf(delimiter, end + 1) : -1;
      if (
        !delimiter ||
        close < 0 ||
        close >= to ||
        source.slice(end, close).includes("\n")
      )
        return [cursor, this.atom("raw", source.slice(index, cursor))];
      return [close + 1, this.atom("raw", source.slice(index, close + 1))];
    }
    if (name === "begin") {
      const begin = /^\\begin\s*\{([^{}]+)\}/.exec(
        source.slice(index, index + 200),
      );
      if (begin) {
        const environment = begin[1] ?? "";
        const end = environmentEnd(source, this.masked, index, environment);
        if (end > 0 && end <= to)
          return [
            end,
            this.atom(
              mathEnvironments.has(environment) ? "math" : "raw",
              source.slice(index, end),
            ),
          ];
      }
    }
    const markName = markCommands[name];
    if (markName && source[cursor] === "{") {
      const end = groupEnd(source, cursor);
      if (end > 0 && end <= to) {
        const mark = this.schema.marks[markName]!.create({ command: name });
        return [end, this.marked(index, end, mark, cursor + 1, end - 1)];
      }
    }
    if (name === "href" && source[cursor] === "{") {
      const urlEnd = groupEnd(source, cursor);
      if (urlEnd > 0 && source[urlEnd] === "{") {
        const end = groupEnd(source, urlEnd);
        if (end > 0 && end <= to) {
          const url = source.slice(cursor + 1, urlEnd - 1);
          const mark = this.schema.marks.link!.create({
            href: unescapeUrl(url),
            source: url,
          });
          return [end, this.marked(index, end, mark, urlEnd + 1, end - 1)];
        }
      }
    }
    // Arguments: a star, options, then required groups.
    let end = cursor;
    if (source[end] === "*") end++;
    while (source[end] === "[") {
      const close = groupEnd(source, end, "[");
      if (close < 0 || close > to) break;
      end = close;
    }
    while (source[end] === "{") {
      const close = groupEnd(source, end);
      if (close < 0 || close > to) break;
      end = close;
    }
    const raw = source.slice(index, end);
    const kind: LatexInlineKind =
      name === "url" && end > cursor
        ? "url"
        : citeCommand.test(name) && end > cursor
          ? "cite"
          : refCommand.test(name) && end > cursor
            ? "ref"
            : "raw";
    return [end, this.atom(kind, raw)];
  }

  /** A formatting group, or its raw source if it does not round-trip. */
  marked(
    from: number,
    to: number,
    mark: Mark,
    innerFrom: number,
    innerTo: number,
  ) {
    const inner = this.inline(innerFrom, innerTo);
    const nodes = inner.map((node) => node.mark(mark.addToSet(node.marks)));
    try {
      const paragraph = this.schema.nodes.paragraph!.create({}, nodes);
      const writer = new SourceWriter();
      writeInline(paragraph, 0, writer);
      if (nodes.length && writer.out === this.source.slice(from, to))
        return nodes;
    } catch {
      // Falls through to raw.
    }
    return [this.atom("raw", this.source.slice(from, to))];
  }

  document(): ProseMirrorNode[] {
    const source = this.source;
    const masked = this.masked;
    const begin = /\\begin\s*\{document\}/.exec(masked);
    const blocks: ProseMirrorNode[] = [];
    let bodyStart: number;
    let bodyEnd = source.length;
    let end: ProseMirrorNode | null = null;
    if (begin) {
      const preambleEnd = begin.index + begin[0].length;
      bodyStart = whitespaceEnd(source, preambleEnd, source.length);
      blocks.push(
        this.raw(
          source.slice(0, preambleEnd),
          "preamble",
          source.slice(preambleEnd, bodyStart),
        ),
      );
      const close = masked.lastIndexOf("\\end{document}");
      if (close >= bodyStart) {
        const trailing = source.slice(close).trimEnd().length + close;
        end = this.raw(
          source.slice(close, trailing),
          "end",
          source.slice(trailing),
        );
        bodyEnd = close;
      }
    } else {
      bodyStart = whitespaceEnd(source, 0, source.length);
      if (bodyStart > 0)
        blocks.push(this.emptyParagraph(source.slice(0, bodyStart)));
    }
    if (bodyStart < bodyEnd) blocks.push(...this.blocks(bodyStart, bodyEnd));
    else if (begin || !blocks.length) blocks.push(this.emptyParagraph());
    if (end) blocks.push(end);
    return blocks;
  }
}

/**
 * Verifies that every adjacent top-level block pair keeps its exact source gap
 * under `latexBlockSeparator`, avoiding a redundant full-document serialization.
 */
function separatorsMatch(doc: ProseMirrorNode): boolean {
  const count = doc.childCount;
  for (let i = 0; i < count - 1; i++) {
    const child = doc.child(i);
    const next = doc.child(i + 1);
    if (latexBlockSeparator(child, next) !== String(child.attrs.gap ?? "")) {
      return false;
    }
  }
  return true;
}

/** The visual document of some LaTeX source. */
export function parseLatex(source: string, schema: Schema = latexSchema) {
  const parser = new Parser(source, schema);
  try {
    const doc = schema.nodes.doc!.create(null, parser.document());
    doc.check();
    // Every block is already verified by `checked()` or kept raw; checking
    // block separators is O(blocks) and avoids a redundant 3rd full-doc
    // serialization in production (still assert full round-trip in DEV).
    if (
      separatorsMatch(doc) &&
      (!import.meta.env?.DEV || serializeLatex(doc) === source)
    ) {
      return doc;
    }
  } catch {
    // Falls back to one raw block.
  }
  return schema.nodes.doc!.create(null, [
    schema.nodes.rawBlock!.create({ raw: source, kind: "source", gap: "" }),
  ]);
}
