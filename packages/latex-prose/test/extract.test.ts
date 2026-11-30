import { expect, test } from "bun:test";

import {
  decodeLatexWord,
  extractProse,
  macroSignatures,
  type ProseOptions,
} from "../src/index.js";

const words = (text: string, options?: ProseOptions) =>
  extractProse(text, options).flatMap((item) =>
    item.type === "prose" ? [text.slice(item.from, item.to)] : [],
  );
const document = (body: string) =>
  `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}`;

test("maps each word to its source range, accents included", () => {
  const text = String.raw`Na\"{\i}ve caf\'e $x$ % comment
\emph{done}.`;
  const spans = extractProse(text).filter((item) => item.type === "prose");
  expect(spans.map(({ from, to }) => text.slice(from, to))).toEqual([
    String.raw`Na\"{\i}ve`,
    String.raw`caf\'e`,
    "done",
  ]);
  expect(
    spans.map(({ from, to }) => decodeLatexWord(text.slice(from, to))),
  ).toEqual(["Naïve", "café", "done"]);
});

test("reports roles and document structure in source order", () => {
  const text = String.raw`\documentclass{report}
\title{My Title}
\begin{document}
\begin{abstract}Short.\end{abstract}
\chapter[Intro]{Introduction}
Text\footnote{Note}.
\begin{table}Cell\caption{Cap}\end{table}
\input{chapters/one}
\end{document}`;
  expect(
    extractProse(text).map((item) =>
      item.type === "prose"
        ? `${item.role}${item.preamble ? "*" : ""}:${text.slice(item.from, item.to)}`
        : `${item.type}`,
    ),
  ).toEqual([
    "headers*:My",
    "headers*:Title",
    "document",
    "heading",
    "text:Short",
    "section",
    "headers:Introduction",
    "text:Text",
    "captions:Note",
    "uncounted:Cell",
    "captions:Cap",
    "include",
    "document",
  ]);
  expect(extractProse(text).find((item) => item.type === "section")).toEqual({
    type: "section",
    from: text.indexOf("\\chapter"),
    level: 1,
    line: 5,
    title: "Intro",
  });
});

test("check mode skips spellcheck-only arguments, the preamble and splits words", () => {
  const text = document(
    String.raw`A well-known \SI{3}{\meter} test with \gls{svm}.`,
  );
  expect(words(text)).toEqual(["A", "well-known", "3", "test", "with", "svm"]);
  expect(words(text, { mode: "check" })).toEqual([
    "A",
    "well",
    "known",
    "test",
    "with",
  ]);
});

test("macro signatures skip arguments up to the trailing prose ones", () => {
  expect(
    words(String.raw`\href{https://x.org}{Link text} \multicolumn{2}{c}{Cell}`),
  ).toEqual(["Link", "text", "Cell"]);
  expect(
    words(String.raw`\mybox{key}{Shown} \other{Shown}{key}`, {
      macros: {
        mybox: { arguments: ["key", "prose"] },
        other: { arguments: ["prose", "key"] },
      },
    }),
  ).toEqual(["Shown", "Shown"]);
});

test("caller signatures can turn a built-in signature off for a mode", () => {
  expect(
    words(String.raw`\url{word}`, {
      macros: { url: { arguments: ["url"], only: "check" } },
    }),
  ).toEqual(["word"]);
});

test("every signature's arguments are known kinds", () => {
  const kinds = new Set([
    "prose",
    "key",
    "name",
    "path",
    "url",
    "value",
    "options",
    "code",
    "meta",
  ]);
  for (const signature of Object.values(macroSignatures))
    for (const kind of signature.arguments) expect(kinds.has(kind)).toBe(true);
});
