import type { Fragment, Mark, Node as ProseMirrorNode } from "@tiptap/pm/model";

import { SourceMap, SourceWriter, walkInline } from "../source-map";

/** How text that means itself is written in LaTeX. */
const escapes: Record<string, string> = {
  "\\": "\\textbackslash{}",
  "{": "\\{",
  "}": "\\}",
  $: "\\$",
  "&": "\\&",
  "#": "\\#",
  "%": "\\%",
  _: "\\_",
  "^": "\\textasciicircum{}",
  "~": "\\textasciitilde{}",
  " ": "~",
};
const special = /[\\{}$&#%_^~ ]/;

/** Text as LaTeX that prints it. */
export const escapeLatex = (text: string) =>
  text.replaceAll(new RegExp(special, "g"), (char) => escapes[char] ?? char);

/** A URL as an `\href` argument, where `#`, `%` and `\` need escaping. */
export function escapeUrl(url: string) {
  return url.replaceAll(/[\\#%]/g, (char) => `\\${char}`);
}

export function unescapeUrl(source: string) {
  return source.replaceAll(/\\([\\#%&_~$])/g, "$1");
}

function linkSource(mark: Mark) {
  const href = String(mark.attrs.href ?? "");
  const source = mark.attrs.source;
  return typeof source === "string" && unescapeUrl(source) === href
    ? source
    : escapeUrl(href);
}

function openMark(mark: Mark) {
  if (mark.type.name === "link") return `\\href{${linkSource(mark)}}{`;
  return `\\${String(mark.attrs.command || defaultCommands[mark.type.name] || "textrm")}{`;
}

const defaultCommands: Record<string, string> = {
  bold: "textbf",
  italic: "emph",
  code: "texttt",
};

function writeText(writer: SourceWriter, pos: number, text: string) {
  let run = 0;
  for (let index = 0; index < text.length; index++) {
    const char = text[index] ?? "";
    if (!special.test(char)) continue;
    if (index > run) writer.text(pos + run, text.slice(run, index));
    writer.mark(pos + index);
    writer.write(escapes[char] ?? char);
    run = index + 1;
  }
  if (run < text.length) writer.text(pos + run, text.slice(run));
}

/**
 * Text right after `\foo` would become part of the command's name or
 * arguments, so it needs an empty group in between. Parsed source never needs
 * one, because the parser reads such text into the command.
 */
function needsSeparator(raw: string, text: string) {
  const first = text[0] ?? "";
  // A bare control word takes letters into its name, and a star or options.
  if (/^\\[A-Za-z@]+$/.test(raw)) return /[A-Za-z@*[]/.test(first);
  if (raw === "\\\\") return first === "*" || first === "[";
  // Commands with a star or options so far still take options.
  if (raw === "\\\\*" || /^\\[A-Za-z@]+\*?(?:\[[^]*\])*$/.test(raw))
    return first === "[";
  return false;
}

export function writeInline(
  parent: ProseMirrorNode,
  start: number,
  writer: SourceWriter,
) {
  let previousRaw = "";
  walkInline(parent, start, writer, {
    open: (mark) => {
      writer.write(openMark(mark));
      previousRaw = "";
    },
    close: () => {
      writer.write("}");
      previousRaw = "";
    },
    node: (node, pos) => {
      if (node.isText) {
        const text = node.text ?? "";
        if (previousRaw && needsSeparator(previousRaw, text))
          writer.write("{}");
        writeText(writer, pos, text);
        previousRaw = "";
        return;
      }
      const raw = String(node.attrs.raw ?? "");
      writer.mark(pos);
      writer.write(raw);
      writer.mark(pos + node.nodeSize);
      previousRaw = raw;
    },
    // Links to different places are different marks, so they split anyway.
  });
}

/** Whether two adjacent blocks would run together without a blank line. */
function separator(previous: ProseMirrorNode, next: ProseMirrorNode) {
  const gap = String(previous.attrs.gap ?? "");
  if (
    (previous.type.name === "rawBlock" && previous.attrs.kind === "preamble") ||
    (next.type.name === "rawBlock" && next.attrs.kind === "end")
  )
    return gap;
  // An empty paragraph writes nothing, so whatever follows it is still apart.
  if (previous.type.name === "paragraph" && previous.content.size === 0)
    return gap;
  if (
    previous.type.name === "paragraph" &&
    previous.content.size > 0 &&
    next.type.name === "paragraph" &&
    !/\n[ \t]*\r?\n/.test(gap)
  )
    return gap.includes("\n") ? `\n${gap}` : "\n\n";
  if (!gap.includes("\n")) return `\n${gap}`;
  return gap;
}

function writeBlocks(content: Fragment, start: number, writer: SourceWriter) {
  content.forEach((child, offset, index) => {
    writeBlock(child, start + offset, writer);
    const next = content.maybeChild(index + 1);
    writer.write(next ? separator(child, next) : String(child.attrs.gap ?? ""));
  });
}

/** Writes one block, without the gap after it. */
export function writeBlock(
  node: ProseMirrorNode,
  pos: number,
  writer: SourceWriter,
) {
  writer.mark(pos);
  const attrs = node.attrs;
  switch (node.type.name) {
    case "paragraph":
      writer.mark(pos + 1);
      writeInline(node, pos + 1, writer);
      break;
    case "heading":
      writer.write(
        `\\${String(attrs.command)}${String(attrs.star)}${String(attrs.short)}{`,
      );
      writer.mark(pos + 1);
      writeInline(node, pos + 1, writer);
      writer.write(`}${String(attrs.suffix)}`);
      break;
    case "list":
      writer.write(String(attrs.open));
      node.forEach((item, offset) => {
        const itemPos = pos + 1 + offset;
        writer.mark(itemPos);
        writer.write(String(item.attrs.prefix));
        writeBlocks(item.content, itemPos + 1, writer);
        writer.mark(itemPos + item.nodeSize);
      });
      writer.write(String(attrs.close));
      break;
    case "environment":
      writer.write(String(attrs.open));
      writeBlocks(node.content, pos + 1, writer);
      writer.write(String(attrs.close));
      break;
    default:
      writer.write(String(attrs.raw ?? ""));
  }
  writer.mark(pos + node.nodeSize);
}

/** The separator written after `previous`, before `next` (or end of doc). */
export function latexBlockSeparator(
  previous: ProseMirrorNode,
  next: ProseMirrorNode | null,
) {
  return next ? separator(previous, next) : String(previous.attrs.gap ?? "");
}

/** Serializes one top-level block without its trailing separator. */
export function serializeLatexBlock(
  node: ProseMirrorNode,
  pos = 0,
  map?: SourceMap,
) {
  const writer = new SourceWriter(map);
  writeBlock(node, pos, writer);
  return writer.out;
}

/** The LaTeX source of a visual document. */
export function serializeLatex(doc: ProseMirrorNode, map?: SourceMap) {
  const writer = new SourceWriter(map);
  writeBlocks(doc.content, 0, writer);
  return writer.out;
}

/** The source of a document, with where each position went. */
export function serializeLatexWithMap(doc: ProseMirrorNode) {
  const map = new SourceMap();
  return { text: serializeLatex(doc, map), map };
}

/** The source of one block or inline run, for checking a parse. */
export function blockSource(node: ProseMirrorNode) {
  const writer = new SourceWriter();
  writeBlock(node, 0, writer);
  return writer.out;
}
