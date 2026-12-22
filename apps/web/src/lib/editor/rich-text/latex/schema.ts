import { type Extensions, getSchema, Mark, Node } from "@tiptap/core";
import Link from "@tiptap/extension-link";

/**
 * The visual (rich-text) schema of a LaTeX document. Every node keeps the
 * exact source it does not show (gaps between blocks, command spellings,
 * optional arguments), so serializing an unedited document gives back the
 * same bytes. Whatever it does not model is a raw node holding its source.
 */

const text = (name: string, fallback = "") => ({
  [name]: { default: fallback, rendered: false },
});

/** Blank lines and indentation after a block, before the next one. */
const gap = text("gap", "\n\n");

export const LatexDocument = Node.create({
  name: "doc",
  topNode: true,
  content: "block+",
});

export const LatexText = Node.create({ name: "text", group: "inline" });

export const LatexParagraph = Node.create({
  name: "paragraph",
  group: "block",
  content: "inline*",
  priority: 1000,
  addAttributes: () => gap,
  parseHTML: () => [{ tag: "p" }],
  renderHTML: () => ["p", 0],
});

export const headingLevels: Record<string, number> = {
  part: 1,
  chapter: 1,
  section: 2,
  subsection: 3,
  subsubsection: 4,
  paragraph: 5,
  subparagraph: 6,
};

export const LatexHeading = Node.create({
  name: "heading",
  group: "block",
  content: "inline*",
  defining: true,
  addAttributes: () => ({
    command: { default: "section", rendered: false },
    ...text("star"),
    /** An optional short title, as written: `[Short]`. */
    ...text("short"),
    /** The rest of the line, such as a `\label`. */
    ...text("suffix"),
    ...gap,
  }),
  parseHTML: () =>
    [1, 2, 3, 4, 5, 6].map((level) => ({
      tag: `h${level}`,
      attrs: {
        command:
          Object.entries(headingLevels).find(
            ([, value]) => value === Math.max(2, level),
          )?.[0] ?? "section",
      },
    })),
  renderHTML: ({ node }) => [
    `h${headingLevels[String(node.attrs.command)] ?? 2}`,
    0,
  ],
});

/** `itemize`, `enumerate` and `description`. */
export const LatexList = Node.create({
  name: "list",
  group: "block",
  content: "item+",
  addAttributes: () => ({
    environment: { default: "itemize", rendered: false },
    open: { default: "\\begin{itemize}", rendered: false },
    close: { default: "\\end{itemize}", rendered: false },
    ...gap,
  }),
  parseHTML: () => [
    { tag: "ul" },
    {
      tag: "ol",
      attrs: {
        environment: "enumerate",
        open: "\\begin{enumerate}",
        close: "\\end{enumerate}",
      },
    },
  ],
  renderHTML: ({ node }) => [
    node.attrs.environment === "enumerate" ? "ol" : "ul",
    { "data-environment": node.attrs.environment },
    0,
  ],
});

export const LatexItem = Node.create({
  name: "item",
  content: "block+",
  defining: true,
  addAttributes: () => ({
    /** The whitespace before `\item`, `\item` itself and its `[label]`. */
    prefix: { default: "\n  \\item ", rendered: false },
  }),
  parseHTML: () => [{ tag: "li" }],
  renderHTML: () => ["li", 0],
});

/** Environments whose body is ordinary text, such as `quote` or `abstract`. */
export const LatexEnvironment = Node.create({
  name: "environment",
  group: "block",
  content: "block+",
  defining: true,
  addAttributes: () => ({
    name: { default: "quote", rendered: false },
    open: { default: "\\begin{quote}\n", rendered: false },
    close: { default: "\\end{quote}", rendered: false },
    ...gap,
  }),
  parseHTML: () => [{ tag: "blockquote" }],
  renderHTML: ({ node }) => [
    "blockquote",
    { "data-environment": node.attrs.name },
    0,
  ],
});

/** Display math, edited as source and shown rendered. */
export const LatexMathBlock = Node.create({
  name: "mathBlock",
  group: "block",
  atom: true,
  selectable: true,
  addAttributes: () => ({ ...text("raw"), ...gap }),
  renderHTML: ({ node }) => [
    "div",
    { "data-math": "display" },
    String(node.attrs.raw),
  ],
});

export type RawBlockKind =
  | "preamble"
  | "end"
  | "comment"
  | "command"
  | "figure"
  | "table"
  | "environment"
  | "source";

/** Source the visual editor does not model, kept byte for byte. */
export const LatexRawBlock = Node.create({
  name: "rawBlock",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes: () => ({
    ...text("raw"),
    kind: { default: "source", rendered: false },
    ...gap,
  }),
  renderHTML: ({ node }) => ["pre", String(node.attrs.raw)],
});

export type LatexInlineKind =
  "raw" | "math" | "cite" | "ref" | "url" | "comment" | "newline" | "linebreak";

/** An inline piece of source: math, a citation, a comment, a line break… */
export const LatexInline = Node.create({
  name: "latex",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes: () => ({
    kind: { default: "raw", rendered: false },
    ...text("raw"),
  }),
  renderHTML: ({ node }) => [
    "span",
    { "data-latex": node.attrs.kind },
    String(node.attrs.raw),
  ],
  renderText: ({ node }) =>
    node.attrs.kind === "newline" ? " " : String(node.attrs.raw),
});

const commandMark = (
  name: string,
  command: string,
  tags: string[],
  render: string,
) =>
  Mark.create({
    name,
    addAttributes: () => ({ command: { default: command, rendered: false } }),
    parseHTML: () => tags.map((tag) => ({ tag })),
    renderHTML: () => [render, 0],
  });

export const LatexBold = commandMark(
  "bold",
  "textbf",
  ["strong", "b"],
  "strong",
);
export const LatexItalic = commandMark("italic", "emph", ["em", "i"], "em");
export const LatexCode = commandMark("code", "texttt", ["code"], "code");

/** `\href{url}{text}`. `source` is the URL argument as written. */
export const LatexLink = Link.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      source: { default: null, rendered: false },
    };
  },
}).configure({ autolink: false, openOnClick: false, linkOnPaste: true });

export const latexExtensions: Extensions = [
  LatexDocument,
  LatexText,
  LatexParagraph,
  LatexHeading,
  LatexList,
  LatexItem,
  LatexEnvironment,
  LatexMathBlock,
  LatexRawBlock,
  LatexInline,
  LatexBold,
  LatexItalic,
  LatexCode,
  LatexLink,
];

export const latexSchema = getSchema(latexExtensions);
