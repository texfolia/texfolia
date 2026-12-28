import { GFM, type MarkdownConfig, parser } from "@lezer/markdown";

const dollar = 36;
const backslash = 92;

/** A dollar next to a space or a digit is more likely money than math. */
const inlineMath =
  /^(?:\$\$(?:\\[^]|[^\\$])+\$\$|\\\[[^]+?\\\]|\\\([^]+?\\\)|\$(?=\S)(?:\\[^]|[^\\$])+(?<!\s)\$(?!\d))/;

/** What ends the display math that a line opens, unless text follows it. */
function mathEnd(line: string) {
  const [, open, rest = ""] = /^(\$\$|\\\[)(.*)$/.exec(line) ?? [];
  if (!open) return null;
  const end = open === "$$" ? "$$" : "\\]";
  const at = rest.indexOf(end);
  return at === -1 || !rest.slice(at + 2).trim() ? end : null;
}

/** Math between dollars or LaTeX's own delimiters. */
const math: MarkdownConfig = {
  defineNodes: [
    { name: "InlineMath" },
    { name: "BlockMath", block: true },
    { name: "MathText" },
  ],
  parseInline: [
    {
      name: "InlineMath",
      before: "Escape",
      parse(cx, next, from) {
        if (next !== dollar && next !== backslash) return -1;
        const found = inlineMath.exec(cx.slice(from, cx.end))?.[0];
        return found
          ? cx.addElement(cx.elt("InlineMath", from, from + found.length))
          : -1;
      },
    },
  ],
  parseBlock: [
    {
      name: "BlockMath",
      before: "FencedCode",
      parse(cx, line) {
        const end = mathEnd(line.text.slice(line.pos));
        if (!end) return false;
        const from = cx.lineStart + line.pos;
        const lines = [];
        // TeX allows no blank line in math, so an unclosed formula ends there.
        for (let skip = 2; line.pos < line.text.length; skip = 0) {
          const to = cx.lineStart + line.text.length;
          lines.push(cx.elt("MathText", cx.lineStart + line.pos, to));
          const closes = line.text.includes(end, line.pos + skip);
          if (!cx.nextLine() || closes) break;
        }
        cx.addElement(cx.elt("BlockMath", from, cx.prevLineEnd(), lines));
        return true;
      },
      endLeaf: (_cx, line) => mathEnd(line.text.slice(line.pos)) !== null,
    },
  ],
};

const markdown = parser.configure([GFM, math]);

export const parseReply = (source: string) => markdown.parse(source).topNode;

export type ReplyNode = ReturnType<typeof parseReply>;

/** What to typeset, or null while the formula is still being written. */
export function formulaOf(source: string) {
  const [, open, tex] =
    /^(\$\$|\\\[|\$|\\\()([^]+?)(?:\$\$|\\\]|\$|\\\))\s*$/.exec(source) ?? [];
  if (!open || !tex) return null;
  return { tex, displayMode: open === "$$" || open === "\\[" };
}

/** The address of a link that is safe to offer, which only web pages are. */
export function webAddress(address: string) {
  const url = address.replace(/^<|>$/g, "");
  return /^https?:\/\//i.test(url) ? url : null;
}
