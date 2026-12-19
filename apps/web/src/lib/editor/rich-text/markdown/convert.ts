import type {
  Fragment,
  Mark,
  Node as ProseMirrorNode,
  Schema,
} from "@tiptap/pm/model";

import type { SourceMap } from "../source-map";
import { SourceWriter, walkInline } from "../source-map";
import { markdownSchema } from "./schema";

/**
 * Markdown ↔ rich text for the scratchpad. Text is written as it is, without
 * escaping, so typed `*stars*` read back as emphasis, the way Markdown
 * shortcuts work. Every block and inline group is checked against its source,
 * and anything that does not round-trip is kept as raw text.
 */

const fence = /^( {0,3})(`{3,}|~{3,})[^\n]*$/;
const headingLine = /^ {0,3}(#{1,6})(?:[ \t]+|$)/;
const ruleLine = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const itemLine =
  /^([ \t]*)((?:[-*+]|\d{1,9}[.)])(?:[ \t]+|$)(?:\[[ xX]\][ \t]+)?)/;
const quoteLine = /^ {0,3}>[ \t]?/;
const mentionToken = /^@\[([^\]\r\n]+)\]\(mention:([A-Za-z0-9_-]{1,128})\)/;

function lineEnd(source: string, index: number) {
  const newline = source.indexOf("\n", index);
  return newline === -1 ? source.length : newline;
}

/** The start of the next line with text, or the end. */
function nextLine(source: string, index: number) {
  let at = index;
  let lineStart = index;
  while (at < source.length) {
    const char = source[at];
    if (char === "\n") lineStart = at + 1;
    else if (char !== " " && char !== "\t" && char !== "\r") return lineStart;
    at++;
  }
  return source.length;
}

class Parser {
  constructor(
    readonly source: string,
    readonly schema: Schema,
  ) {}

  raw(raw: string, kind = "source") {
    return this.schema.nodes.rawBlock!.create({ raw, kind });
  }

  checked(node: ProseMirrorNode, from: number, to: number) {
    const source = this.source.slice(from, to);
    try {
      const writer = new SourceWriter();
      writeBlock(node, 0, writer);
      if (writer.out === source) return node;
    } catch {
      // Falls through to raw.
    }
    return this.raw(source);
  }

  startsBlock(line: string) {
    return (
      fence.test(line) ||
      headingLine.test(line) ||
      ruleLine.test(line) ||
      itemLine.test(line) ||
      quoteLine.test(line)
    );
  }

  /** The end of a block's text: its lines, and lines that continue it. */
  continued(index: number) {
    let end = lineEnd(this.source, index);
    while (end < this.source.length) {
      const next = lineEnd(this.source, end + 1);
      const line = this.source.slice(end + 1, next);
      if (!line.trim() || this.startsBlock(line)) break;
      end = next;
    }
    return end;
  }

  document() {
    const source = this.source;
    const blocks: ProseMirrorNode[] = [];
    let index = nextLine(source, 0);
    if (index > 0 || !source) {
      blocks.push(
        this.schema.nodes.paragraph!.create({ gap: source.slice(0, index) }),
      );
    }
    while (index < source.length) {
      const [end, node] = this.block(index);
      const next = nextLine(source, end);
      blocks.push(
        node.type.create(
          { ...node.attrs, gap: source.slice(end, next) },
          node.content,
        ),
      );
      index = next;
    }
    return blocks;
  }

  block(index: number): [number, ProseMirrorNode] {
    const source = this.source;
    const schema = this.schema;
    const line = source.slice(index, lineEnd(source, index));
    const opening = fence.exec(line);
    if (opening) {
      const marker = opening[2] ?? "```";
      const openEnd = index + line.length;
      const closing = new RegExp(
        `^ {0,3}${marker.startsWith("`") ? "`" : "~"}{${marker.length},}[ \\t]*$`,
      );
      let at = openEnd;
      while (at < source.length) {
        const start = at + 1;
        const end = lineEnd(source, start);
        if (closing.test(source.slice(start, end))) {
          const empty = start === openEnd + 1;
          const node = schema.nodes.codeBlock!.create(
            {
              open: source.slice(index, empty ? start : openEnd + 1),
              close: empty ? source.slice(start, end) : source.slice(at, end),
            },
            !empty && at > openEnd + 1
              ? schema.text(source.slice(openEnd + 1, at))
              : undefined,
          );
          return [end, this.checked(node, index, end)];
        }
        at = end;
      }
      // An unclosed fence runs to the end.
      const body = source.slice(Math.min(openEnd + 1, source.length));
      const node = schema.nodes.codeBlock!.create(
        {
          open: source.slice(index, Math.min(openEnd + 1, source.length)),
          close: "",
        },
        body ? schema.text(body) : undefined,
      );
      return [source.length, this.checked(node, index, source.length)];
    }
    if (ruleLine.test(line))
      return [index + line.length, this.raw(line, "rule")];
    const heading = headingLine.exec(line);
    if (heading) {
      const end = index + line.length;
      const node = schema.nodes.heading!.create(
        { marker: heading[0] },
        this.inline(index + heading[0].length, end),
      );
      return [end, this.checked(node, index, end)];
    }
    const item = itemLine.exec(line);
    if (item) {
      const end = this.continued(index);
      const node = schema.nodes.item!.create(
        { indent: item[1], marker: item[2] },
        this.inline(index + item[0].length, end),
      );
      return [end, this.checked(node, index, end)];
    }
    const quote = quoteLine.exec(line);
    if (quote) {
      const end = this.continued(index);
      const node = schema.nodes.quote!.create(
        { prefix: quote[0] },
        this.inline(index + quote[0].length, end),
      );
      return [end, this.checked(node, index, end)];
    }
    const end = this.continued(index);
    const node = schema.nodes.paragraph!.create({}, this.inline(index, end));
    return [end, this.checked(node, index, end)];
  }

  inline(from: number, to: number): ProseMirrorNode[] {
    const source = this.source;
    const schema = this.schema;
    const nodes: ProseMirrorNode[] = [];
    let text = "";
    const flush = () => {
      if (text) nodes.push(schema.text(text));
      text = "";
    };
    const push = (...added: ProseMirrorNode[]) => {
      flush();
      nodes.push(...added);
    };
    let index = from;
    while (index < to) {
      const char = source[index] ?? "";
      if (!"\\\n\r@![`*_~".includes(char)) {
        text += char;
        index++;
        continue;
      }
      const rest = source.slice(index, Math.min(to, index + 4096));
      if (char === "\\" && index + 1 < to && source[index + 1] !== "\n") {
        text += source.slice(index, index + 2);
        index += 2;
        continue;
      }
      if (char === "\n" || (char === "\r" && source[index + 1] === "\n")) {
        let end = index + (char === "\r" ? 2 : 1);
        while (end < to && (source[end] === " " || source[end] === "\t")) end++;
        push(
          schema.nodes.markdown!.create({
            kind: "newline",
            raw: source.slice(index, end),
          }),
        );
        index = end;
        continue;
      }
      if (char === "@") {
        const mention = mentionToken.exec(rest);
        if (mention) {
          push(
            schema.nodes.mention!.create({ label: mention[1], id: mention[2] }),
          );
          index += mention[0].length;
          continue;
        }
      }
      if (char === "!" && source[index + 1] === "[") {
        const image = /^!\[[^\]\n]*\]\([^()\s]*(?:\s+"[^"\n]*")?\)/.exec(rest);
        if (image) {
          push(schema.nodes.markdown!.create({ kind: "image", raw: image[0] }));
          index += image[0].length;
          continue;
        }
      }
      if (char === "[") {
        const link = /^\[((?:\\.|[^\]\\\n])+)\]\(([^()\s]+)\)/.exec(rest);
        if (link) {
          const end = index + link[0].length;
          const href = link[2] ?? "";
          const mark = schema.marks.link!.create({ href, source: href });
          const textStart = index + 1;
          const textEnd = textStart + (link[1] ?? "").length;
          push(...this.marked(index, end, mark, textStart, textEnd));
          index = end;
          continue;
        }
      }
      if (char === "`") {
        const ticks = /^`+/.exec(rest)?.[0] ?? "`";
        const close = source.indexOf(ticks, index + ticks.length);
        if (
          close > index + ticks.length &&
          close + ticks.length <= to &&
          source[close + ticks.length] !== "`"
        ) {
          const end = close + ticks.length;
          const mark = schema.marks.code!.create({ delimiter: ticks });
          const inner = source.slice(index + ticks.length, close);
          if (!inner.includes("\n")) {
            push(schema.text(inner, [mark]));
            index = end;
            continue;
          }
        }
        text += ticks;
        index += ticks.length;
        continue;
      }
      const delimiter = /^(\*\*|__|~~|\*|_)/.exec(rest)?.[0];
      if (delimiter) {
        const groupEnd = this.closing(index, to, delimiter);
        if (groupEnd > 0) {
          const name =
            delimiter === "~~"
              ? "strike"
              : delimiter.length === 2
                ? "bold"
                : "italic";
          const mark = schema.marks[name]!.create({ delimiter });
          push(
            ...this.marked(
              index,
              groupEnd,
              mark,
              index + delimiter.length,
              groupEnd - delimiter.length,
            ),
          );
          index = groupEnd;
          continue;
        }
        text += delimiter;
        index += delimiter.length;
        continue;
      }
      text += char;
      index++;
    }
    flush();
    return nodes;
  }

  /** The end of an emphasis group opened at `index`, or -1. */
  closing(index: number, to: number, delimiter: string) {
    const source = this.source;
    const after = source[index + delimiter.length] ?? "";
    const before = source[index - 1] ?? "";
    if (!after || /\s/.test(after)) return -1;
    // `_` inside a word is text, as in snake_case.
    if (delimiter.startsWith("_") && /[\p{L}\p{N}]/u.test(before)) return -1;
    let at = index + delimiter.length + 1;
    while (at <= to - delimiter.length) {
      if (source[at] === "\\") {
        at += 2;
        continue;
      }
      if (source[at] === "\n" && source[at + 1] === "\n") return -1;
      if (
        source.startsWith(delimiter, at) &&
        !/\s/.test(source[at - 1] ?? " ") &&
        source[at + delimiter.length] !== delimiter[0] &&
        (!delimiter.startsWith("_") ||
          !/[\p{L}\p{N}]/u.test(source[at + delimiter.length] ?? ""))
      )
        return at + delimiter.length;
      at++;
    }
    return -1;
  }

  marked(
    from: number,
    to: number,
    mark: Mark,
    innerFrom: number,
    innerTo: number,
  ): ProseMirrorNode[] {
    const nodes = this.inline(innerFrom, innerTo).map((node) =>
      node.mark(mark.addToSet(node.marks)),
    );
    try {
      const paragraph = this.schema.nodes.paragraph!.create({}, nodes);
      const writer = new SourceWriter();
      writeInline(paragraph, 0, writer);
      if (nodes.length && writer.out === this.source.slice(from, to))
        return nodes;
    } catch {
      // Falls through to text.
    }
    return [this.schema.text(this.source.slice(from, to))];
  }
}

function openMark(mark: Mark) {
  if (mark.type.name === "link") return "[";
  return String(mark.attrs.delimiter ?? "");
}

function closeMark(mark: Mark) {
  if (mark.type.name === "link") {
    const href = String(mark.attrs.href ?? "");
    const source = mark.attrs.source;
    const written =
      typeof source === "string" && source === href
        ? href
        : /[\s()<>]/.test(href)
          ? `<${href.replaceAll(/[<>]/g, encodeURIComponent)}>`
          : href;
    return `](${written})`;
  }
  return String(mark.attrs.delimiter ?? "");
}

function writeInline(
  parent: ProseMirrorNode,
  start: number,
  writer: SourceWriter,
) {
  walkInline(parent, start, writer, {
    open: (mark) => writer.write(openMark(mark)),
    close: (mark) => writer.write(closeMark(mark)),
    node: (node, pos) => {
      if (node.isText) {
        writer.text(pos, node.text ?? "");
        return;
      }
      writer.mark(pos);
      writer.write(
        node.type.name === "mention"
          ? `@[${String(node.attrs.label)}](mention:${String(node.attrs.id)})`
          : String(node.attrs.raw ?? ""),
      );
      writer.mark(pos + node.nodeSize);
    },
  });
}

function writeBlock(node: ProseMirrorNode, pos: number, writer: SourceWriter) {
  writer.mark(pos);
  const attrs = node.attrs;
  const prefix: Record<string, () => string> = {
    paragraph: () => "",
    heading: () => String(attrs.marker),
    item: () => `${String(attrs.indent)}${String(attrs.marker)}`,
    quote: () => String(attrs.prefix),
  };
  const before = prefix[node.type.name];
  if (before) {
    writer.write(before());
    writer.mark(pos + 1);
    writeInline(node, pos + 1, writer);
  } else if (node.type.name === "codeBlock") {
    writer.write(String(attrs.open));
    writer.mark(pos + 1);
    writer.text(pos + 1, node.textContent);
    writer.write(String(attrs.close));
  } else writer.write(String(attrs.raw ?? ""));
  writer.mark(pos + node.nodeSize);
}

/** Whether two blocks would run together, given the gap between them. */
function separator(previous: ProseMirrorNode, next: ProseMirrorNode) {
  const gap = String(previous.attrs.gap ?? "");
  if (previous.type.name === "paragraph" && previous.content.size === 0)
    return gap;
  const blank = /\n[ \t\r]*\n/.test(gap);
  const lazy = ["paragraph", "item", "quote"].includes(previous.type.name);
  if (next.type.name === "paragraph" && lazy && !blank) return "\n\n";
  if (!gap.includes("\n")) return "\n";
  return gap;
}

function writeBlocks(content: Fragment, writer: SourceWriter) {
  content.forEach((child, offset, index) => {
    writeBlock(child, offset, writer);
    const next = content.maybeChild(index + 1);
    writer.write(next ? separator(child, next) : String(child.attrs.gap ?? ""));
  });
}

/** The separator written after `previous`, before `next` (or end of doc). */
export function markdownBlockSeparator(
  previous: ProseMirrorNode,
  next: ProseMirrorNode | null,
) {
  return next ? separator(previous, next) : String(previous.attrs.gap ?? "");
}

/** Serializes one top-level block without its trailing separator. */
export function serializeMarkdownBlock(
  node: ProseMirrorNode,
  pos = 0,
  map?: SourceMap,
) {
  const writer = new SourceWriter(map);
  writeBlock(node, pos, writer);
  return writer.out;
}

export function serializeMarkdown(doc: ProseMirrorNode, map?: SourceMap) {
  const writer = new SourceWriter(map);
  writeBlocks(doc.content, writer);
  return writer.out;
}

export function parseMarkdown(source: string, schema: Schema = markdownSchema) {
  try {
    const doc = schema.nodes.doc!.create(
      null,
      new Parser(source, schema).document(),
    );
    doc.check();
    if (serializeMarkdown(doc) === source) return doc;
  } catch {
    // Falls back to one raw block.
  }
  return schema.nodes.doc!.create(null, [
    schema.nodes.rawBlock!.create({ raw: source, gap: "" }),
  ]);
}
