import { expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { loadMathRenderer } from "#lib/editor/math/renderer.ts";

import { AgentMarkdown } from "./agent-markdown.tsx";

/** The HTML of a reply, without class names or the icons of buttons. */
const html = (text: string) =>
  renderToStaticMarkup(<AgentMarkdown text={text} />)
    .replace(/^<div[^>]*>|<\/div>$/g, "")
    .replace(/ class="[^"]*"/g, "")
    .replace(/<button.*?<\/button>/g, "")
    .replace(/>\s+/g, ">");

test.each([
  [
    "emphasis and code",
    "**b** *i* ~~s~~ `c`",
    "<p><strong>b</strong><em>i</em><s>s</s><code>c</code></p>",
  ],
  [
    "headings below the panel's title",
    "# One\n### Three",
    "<h4>One</h4><h6>Three</h6>",
  ],
  [
    "lists",
    "- a\n- b\n\n3. c",
    '<ul><li><p>a</p></li><li><p>b</p></li></ul><ol start="3"><li><p>c</p></li></ol>',
  ],
  [
    "code as it was written",
    "```latex\n\\a\n\n  {**b**}\n```",
    "<div><pre><code>\\a\n\n  {**b**}</code></pre></div>",
  ],
  [
    "tables with empty cells",
    "| a | b |\n|---|--:|\n|   | 2 |",
    '<div><table><thead><tr><th style="text-align:left">a</th><th style="text-align:right">b</th></tr></thead><tbody><tr><td style="text-align:left"></td><td style="text-align:right">2</td></tr></tbody></table></div>',
  ],
])("shows %s", (_name, source, expected) => {
  expect(html(source)).toBe(expected);
});

test("shows HTML as text and links only to web pages", () => {
  expect(html('<img src="x" onerror="alert(1)">\n\n<b>bold</b>')).not.toMatch(
    /<(?:img|b)\b/,
  );
  expect(html("[a](javascript:alert(1)) [b](data:text/html,x)")).not.toContain(
    "<a",
  );
  // Loading the image would tell its site what the reply says.
  expect(html("![chart](https://example.org/x.png)")).toBe(
    '<p><a href="https://example.org/x.png" target="_blank" rel="noreferrer">chart</a></p>',
  );
  expect(html("See https://doi.org/10.1016/S0140-6736(20)30183-5.")).toBe(
    '<p>See <a href="https://doi.org/10.1016/S0140-6736(20)30183-5" target="_blank" rel="noreferrer">https://doi.org/10.1016/S0140-6736(20)30183-5</a>.</p>',
  );
  expect(html("As shown in [1] and [@smith].")).toBe(
    "<p>As shown in [1] and [@smith].</p>",
  );
});

test("a reply that is still being written shows all that it says so far", () => {
  const reply =
    "# Title\n\nSome **bold** [link](https://example.org) and $x^2$.\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n$$\na\n+ b\n$$\n\n```tex\n\\end{x}\n```\n";
  for (let end = 1; end <= reply.length; end++)
    expect(() => html(reply.slice(0, end))).not.toThrow();
  expect(html("Some **bold")).toBe("<p>Some **bold</p>");
  expect(html("```tex\n\\end{x}")).toContain("<code>\\end{x}</code>");
  expect(html("$$\na\n+ b")).toBe("<code>$$\na\n+ b</code>");
});

test("typesets math once KaTeX has loaded, and leaves money alone", async () => {
  expect(html("$x$")).toBe("<p><code>$x$</code></p>");
  await loadMathRenderer();
  const formulas = (text: string) => html(text).match(/<math/g)?.length ?? 0;
  expect(formulas("Let $x$, \\(y\\) and \\[ z \\]\n$$\na\n+ b\n$$")).toBe(4);
  expect(formulas("It costs $5 and then $10.")).toBe(0);
  expect(html("$\\nonsense{$")).toBe("<p><code>$\\nonsense{$</code></p>");
});
