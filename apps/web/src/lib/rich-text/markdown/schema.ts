import {
  type Extensions,
  getSchema,
  Mark,
  type MarkConfig,
  Node,
} from "@tiptap/core";
import Link from "@tiptap/extension-link";

/**
 * The rich-text schema of a Markdown note. Like the LaTeX schema, every node
 * keeps the markup it does not show, so an unedited note serializes back to
 * the same text. Lists are flat: each item is one line with its indentation
 * and marker, which keeps nested and loose lists exact.
 */

const gap = { gap: { default: "\n\n", rendered: false } };

export const MarkdownDocument = Node.create({
  name: "doc",
  topNode: true,
  content: "block+",
});

export const MarkdownText = Node.create({ name: "text", group: "inline" });

export const MarkdownParagraph = Node.create({
  name: "paragraph",
  group: "block",
  content: "inline*",
  priority: 1000,
  addAttributes: () => gap,
  parseHTML: () => [{ tag: "p" }],
  renderHTML: () => ["p", 0],
});

export const MarkdownHeading = Node.create({
  name: "heading",
  group: "block",
  content: "inline*",
  defining: true,
  addAttributes: () => ({
    /** `#`s and the space after them. */
    marker: { default: "# ", rendered: false },
    ...gap,
  }),
  parseHTML: () =>
    [1, 2, 3, 4, 5, 6].map((level) => ({
      tag: `h${level}`,
      attrs: { marker: `${"#".repeat(level)} ` },
    })),
  renderHTML: ({ node }) => [`h${headingLevel(node.attrs.marker)}`, 0],
});

export function headingLevel(marker: unknown) {
  return Math.min(6, Math.max(1, /#+/.exec(String(marker))?.[0].length ?? 1));
}

/** One list item line: `  - text`, `1. text` or `- [ ] task`. */
export const MarkdownItem = Node.create({
  name: "item",
  group: "block",
  content: "inline*",
  defining: true,
  addAttributes: () => ({
    indent: { default: "", rendered: false },
    marker: { default: "- ", rendered: false },
    ...gap,
  }),
  parseHTML: () => [{ tag: "li" }],
  renderHTML: ({ node }) => {
    const indent = String(node.attrs.indent).replaceAll("\t", "    ").length;
    return [
      "div",
      {
        "data-item": "",
        "data-marker": displayMarker(String(node.attrs.marker)),
        style: indent ? `margin-left: ${indent * 0.6}em` : null,
      },
      0,
    ];
  },
});

/** How a list marker shows: a bullet, its number, or a checkbox. */
export function displayMarker(marker: string) {
  if (/\[[xX]\]/.test(marker)) return "☑";
  if (marker.includes("[ ]")) return "☐";
  const number = /^\d+[.)]/.exec(marker);
  return number ? number[0] : "•";
}

export const MarkdownQuote = Node.create({
  name: "quote",
  group: "block",
  content: "inline*",
  defining: true,
  addAttributes: () => ({
    prefix: { default: "> ", rendered: false },
    ...gap,
  }),
  parseHTML: () => [{ tag: "blockquote" }],
  renderHTML: () => ["blockquote", 0],
});

export const MarkdownCodeBlock = Node.create({
  name: "codeBlock",
  group: "block",
  content: "text*",
  marks: "",
  code: true,
  defining: true,
  addAttributes: () => ({
    /** The opening fence line and its newline. */
    open: { default: "```\n", rendered: false },
    /** The newline and closing fence, if there is one. */
    close: { default: "\n```", rendered: false },
    ...gap,
  }),
  parseHTML: () => [{ tag: "pre", preserveWhitespace: "full" }],
  renderHTML: () => ["pre", ["code", 0]],
});

/** Markup the editor shows as it is, such as a rule or a table. */
export const MarkdownRawBlock = Node.create({
  name: "rawBlock",
  group: "block",
  atom: true,
  selectable: true,
  addAttributes: () => ({
    raw: { default: "", rendered: false },
    kind: { default: "source", rendered: false },
    ...gap,
  }),
  renderHTML: ({ node }) =>
    node.attrs.kind === "rule" ? ["hr"] : ["pre", String(node.attrs.raw)],
});

/** A line break inside a paragraph, or inline markup such as an image. */
export const MarkdownInline = Node.create({
  name: "markdown",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes: () => ({
    kind: { default: "raw", rendered: false },
    raw: { default: "", rendered: false },
  }),
  renderHTML: ({ node }) => ["span", String(node.attrs.raw)],
  renderText: ({ node }) =>
    node.attrs.kind === "newline" ? "\n" : String(node.attrs.raw),
});

/** `@[Name](mention:<userId>)`. */
export const MarkdownMention = Node.create({
  name: "mention",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes: () => ({
    id: { default: "", rendered: false },
    label: { default: "User", rendered: false },
  }),
  renderHTML: ({ node }) => [
    "span",
    { "data-mention-id": node.attrs.id },
    `@${String(node.attrs.label)}`,
  ],
  renderText: ({ node }) => `@${String(node.attrs.label)}`,
});

const delimiterMark = (
  name: string,
  delimiter: string,
  tags: string[],
  render: string,
  extra: Partial<MarkConfig> = {},
) =>
  Mark.create({
    name,
    ...extra,
    addAttributes: () => ({
      delimiter: { default: delimiter, rendered: false },
    }),
    parseHTML: () => tags.map((tag) => ({ tag })),
    renderHTML: () => [render, 0],
  });

export const MarkdownBold = delimiterMark(
  "bold",
  "**",
  ["strong", "b"],
  "strong",
);
export const MarkdownItalic = delimiterMark("italic", "*", ["em", "i"], "em");
export const MarkdownStrike = delimiterMark("strike", "~~", ["s", "del"], "s");
export const MarkdownCode = delimiterMark("code", "`", ["code"], "code", {
  excludes: "_",
  code: true,
});

export const MarkdownLink = Link.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      /** What was between the parentheses, as written. */
      source: { default: null, rendered: false },
    };
  },
}).configure({ autolink: false, openOnClick: false, linkOnPaste: true });

export const markdownExtensions: Extensions = [
  MarkdownDocument,
  MarkdownText,
  MarkdownParagraph,
  MarkdownHeading,
  MarkdownItem,
  MarkdownQuote,
  MarkdownCodeBlock,
  MarkdownRawBlock,
  MarkdownInline,
  MarkdownMention,
  MarkdownBold,
  MarkdownItalic,
  MarkdownStrike,
  MarkdownCode,
  MarkdownLink,
];

export const markdownSchema = getSchema(markdownExtensions);
