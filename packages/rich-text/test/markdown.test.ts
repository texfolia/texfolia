import { describe, expect, test } from "bun:test";

import { parseMarkdown, serializeMarkdown } from "../src/markdown/convert";
import { markdownSchema } from "../src/markdown/schema";

const note = `# Plan

Ask @[Ann Lee](mention:user_1) about **section 2** and *the figures* and _notes_.
See [the guide](https://example.com/guide) and \`main.tex\`.

- first
  - nested
- [ ] task
1. one
2. two

> quoted
> again

\`\`\`latex
\\begin{equation}
x
\\end{equation}
\`\`\`

---
| a | b |
|---|---|
snake_case and 2 * 3 stay text. ~~gone~~
`;

function blocks(source: string) {
  return parseMarkdown(source).content.content.map((node) =>
    node.type.name === "rawBlock" ? `raw:${node.attrs.kind}` : node.type.name,
  );
}

describe("parseMarkdown", () => {
  test("keeps the note exactly", () => {
    expect(serializeMarkdown(parseMarkdown(note))).toBe(note);
  });

  test("models headings, lists, quotes and code", () => {
    expect(blocks(note)).toEqual([
      "heading",
      "paragraph",
      "item",
      "item",
      "item",
      "item",
      "item",
      "quote",
      "quote",
      "codeBlock",
      "raw:rule",
      "paragraph",
    ]);

    const doc = parseMarkdown(note);
    const nested = doc.child(3);

    expect(nested.attrs.indent).toBe("  ");
    expect(doc.child(4).attrs.marker).toBe("- [ ] ");
    expect(doc.child(9).textContent).toBe(
      "\\begin{equation}\nx\n\\end{equation}",
    );
  });

  test("reads mentions, links and emphasis", () => {
    const paragraph = parseMarkdown(note).child(1);
    const mention = paragraph.content.content.find(
      (node) => node.type.name === "mention",
    );

    expect(mention?.attrs).toEqual({ id: "user_1", label: "Ann Lee" });

    const marks = new Map<string, string[]>();
    paragraph.descendants((node) => {
      if (node.isText)
        marks.set(
          node.text ?? "",
          node.marks.map((mark) => mark.type.name),
        );
    });

    expect(marks.get("section 2")).toEqual(["bold"]);
    expect(marks.get("the figures")).toEqual(["italic"]);
    expect(marks.get("notes")).toEqual(["italic"]);
    expect(marks.get("the guide")).toEqual(["link"]);
    expect(marks.get("main.tex")).toEqual(["code"]);
  });

  test("leaves intraword underscores and lone stars as text", () => {
    const last = parseMarkdown(note).lastChild!;

    expect(last.textContent).toContain("snake_case and 2 * 3 stay text.");
  });

  test("handles empty and blank notes", () => {
    for (const source of ["", "\n", "\n\n# a", "```", "```\n", "- ", "> "])
      expect(serializeMarkdown(parseMarkdown(source))).toBe(source);
  });
});

function random(seed: number) {
  return () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed / 2_147_483_648;
  };
}

const pieces = [
  "a",
  "word ",
  " ",
  "\n",
  "\n\n",
  "  ",
  "# ",
  "## ",
  "- ",
  "* ",
  "1. ",
  "> ",
  "```",
  "~~~",
  "---",
  "**",
  "*",
  "_",
  "__",
  "~~",
  "`",
  "[",
  "]",
  "(",
  ")",
  "](x)",
  "!",
  "\\",
  "@[Ann](mention:u1)",
  "@",
  "- [ ] ",
  "\r\n",
  "\t",
];

describe("parseMarkdown on random notes", () => {
  test("always serializes back to the same text", () => {
    const next = random(444);
    for (let round = 0; round < 3000; round++) {
      let source = "";
      const length = Math.floor(next() * 40);
      for (let index = 0; index < length; index++)
        source += pieces[Math.floor(next() * pieces.length)];

      expect(serializeMarkdown(parseMarkdown(source))).toBe(source);
    }
  });
});

describe("serializeMarkdown after edits", () => {
  test("writes new mentions as tokens", () => {
    const doc = markdownSchema.nodes.doc!.create(null, [
      markdownSchema.nodes.paragraph!.create({ gap: "\n" }, [
        markdownSchema.text("Hi "),
        markdownSchema.nodes.mention!.create({ id: "u2", label: "Bo" }),
      ]),
    ]);

    expect(serializeMarkdown(doc)).toBe("Hi @[Bo](mention:u2)\n");
  });

  test("keeps a paragraph typed after an item apart from it", () => {
    const doc = markdownSchema.nodes.doc!.create(null, [
      markdownSchema.nodes.item!.create(
        { gap: "\n" },
        markdownSchema.text("a"),
      ),
      markdownSchema.nodes.paragraph!.create(
        { gap: "" },
        markdownSchema.text("b"),
      ),
    ]);
    const source = serializeMarkdown(doc);

    expect(source).toBe("- a\n\nb");
    expect(blocks(source)).toEqual(["item", "paragraph"]);
  });

  test("writes links with spaces in angle brackets", () => {
    const link = markdownSchema.marks.link!.create({ href: "a b.md" });
    const doc = markdownSchema.nodes.doc!.create(null, [
      markdownSchema.nodes.paragraph!.create(
        { gap: "" },
        markdownSchema.text("x", [link]),
      ),
    ]);

    expect(serializeMarkdown(doc)).toBe("[x](<a b.md>)");
  });
});
