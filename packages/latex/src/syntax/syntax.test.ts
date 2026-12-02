import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { fileTests } from "@lezer/generator/test";

import { bibtexParser, checkSyntax, parser } from "./index.js";

describe("LaTeX grammar corpus", () => {
  const cases = readFileSync(
    join(import.meta.dir, "../../test/cases.txt"),
    "utf8",
  );
  for (const { name, run } of fileTests(cases, "cases.txt"))
    test(name, () => run(parser));
});

describe("BibTeX grammar corpus", () => {
  const cases = readFileSync(
    join(import.meta.dir, "../../test/bibtex.txt"),
    "utf8",
  );
  for (const { name, run } of fileTests(cases, "bibtex.txt"))
    test(name, () => run(bibtexParser));
});

const messages = (text: string) => checkSyntax(text).map((d) => d.message);

test("checkSyntax passes valid LaTeX including verbatim, comments, and class macros", () => {
  const text = String.raw`% Unmatched { and \begin{foo}
\documentclass{article}
\makeatletter
\newcommand{\my@cmd}[1]{#1}
\makeatother
\begin{document}
\begin{equation*}
  a + b = c
\end{equation*}
Inline $x + y$, display \[z\], and \verb|{unclosed $ |.
\begin{verbatim}
\begin{unclosed} { $
\end{verbatim}
\end{document}`;
  expect(checkSyntax(text)).toEqual([]);
});

test("checkSyntax reports mismatched and unclosed environments, braces, and math", () => {
  expect(messages("\\begin{itemize}\n\\end{enumerate}")[0]).toContain(
    "Mismatched \\end{enumerate}",
  );
  expect(messages("\\begin{document}\nHello")[0]).toContain(
    "Unclosed environment",
  );
  expect(
    messages("\\begin{document}\n\\begin{itemize}\n\\item a\n\\end{document}"),
  ).toEqual(["Unclosed environment “itemize”"]);
  expect(messages("\\end{orphan}")[0]).toContain("Unexpected \\end{orphan}");
  expect(messages("\\begin{verbatim}\nno end")[0]).toContain(
    "Unclosed environment “verbatim”",
  );
  expect(messages("Hello \\textbf{world")[0]).toContain("Unclosed brace");
  expect(messages("Hello }")[0]).toContain("Unmatched closing brace");
  expect(messages("Math $x + y")[0]).toContain("Unclosed math delimiter");
  expect(messages("Math \\(x\\]")[0]).toContain("Mismatched math delimiter");
});

test("checkSyntax reports shared diagnostics with 1-based UTF-16 ranges", () => {
  expect(checkSyntax("Café\n\\begin{itemize}\n", { path: "main.tex" })).toEqual(
    [
      {
        source: "syntax",
        code: "unmatched-environment",
        severity: "error",
        message: "Unclosed environment “itemize”",
        path: "main.tex",
        line: 2,
        column: 1,
        endLine: 2,
        endColumn: 16,
      },
    ],
  );
  expect(checkSyntax("😀 }")[0]).toMatchObject({ column: 4, endColumn: 5 });
});

test("checkSyntax takes rule levels from the config", () => {
  const text = "\\begin{document}\nHello }\n$x";
  expect(
    checkSyntax(text, {
      rules: { "unmatched-brace": "off", "unmatched-math": "warning" },
    }).map(({ code, severity }) => [code, severity]),
  ).toEqual([
    ["unmatched-environment", "error"],
    ["unmatched-math", "warning"],
  ]);
});

test("checkSyntax allows math inside text inside math, and brackets in math", () => {
  const text = String.raw`\(\text{3$\times$3}\) $a \mbox{b $c$}$ \[ \text{if $x$} \]
\begin{align}
  h = \left[ \begin{array}{c} a \\ b \end{array} \right] + \sqrt[3]{x} + [0, 1)
\end{align}`;
  expect(checkSyntax(text)).toEqual([]);
  expect(messages("$a \\text{b $c} d$")).toEqual(["Unclosed math delimiter $"]);
});
