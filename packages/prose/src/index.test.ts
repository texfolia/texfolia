import { beforeAll, expect, test } from "bun:test";

import { countWords, extractProse, initProse, ProseDocument } from "./index.js";

beforeAll(() => initProse());

test("words have UTF-16 ranges and their decoded text", () => {
  const source = String.raw`😀 Na\"{\i}ve caf\'e \section[Short]{Title}`;

  expect(extractProse(source)).toEqual([
    {
      type: "word",
      from: 3,
      to: 13,
      text: "Naïve",
      role: "text",
      preamble: false,
    },
    {
      type: "word",
      from: 14,
      to: 20,
      text: "café",
      role: "text",
      preamble: false,
    },
    { type: "section", from: 21, level: 2, line: 1, title: "Short" },
    {
      type: "word",
      from: 37,
      to: 42,
      text: "Title",
      role: "headers",
      preamble: false,
    },
  ]);
});

test("reports structure", () => {
  const source = String.raw`\begin{document}\begin{abstract}\end{abstract}
\input{chapters/one}\end{document}`;

  expect(extractProse(source)).toEqual([
    { type: "document", from: 0, open: true },
    { type: "abstract", from: 16 },
    { type: "include", from: 47, target: "chapters/one" },
    { type: "document", from: 67, open: false },
  ]);
});

test("runs map back to the source as the document changes", () => {
  let source = String.raw`😀 A \textbf{caf\'e}  is $x$ \emph{very} nice.`;
  const document = new ProseDocument(source);
  const at = (word: string) => {
    const [run] = document.runs();
    const from = run!.text.indexOf(word);
    const range = document.source(0, from, from + word.length);
    return source.slice(range.from, range.to);
  };

  expect(document.runs()).toEqual([
    {
      text: "😀 A café is X very nice.",
      role: "text",
      continued: false,
      from: 0,
      to: source.length,
      placeholders: [13, 14],
    },
  ]);
  expect(at("café")).toBe(String.raw`caf\'e`);
  expect(at("very nice")).toBe("very} nice");

  document.replace(3, 4, "The 😀");
  source = `😀 The 😀${source.slice(4)}`;

  expect(document.runs()[0]?.text).toBe("😀 The 😀 café is X very nice.");
  expect(at("café")).toBe(String.raw`caf\'e`);
  expect(() => document.replace(0, 1000, "")).toThrow("outside the document");
  document.dispose();
});

test("macros of your own replace the built-in ones", () => {
  const words = (source: string) =>
    extractProse(source, {
      macros: { term: ["skip", "prose"], url: [] },
    }).flatMap((item) => (item.type === "word" ? [item.text] : []));

  expect(words(String.raw`\term{key}{Shown} \url{word} \ref{key}`)).toEqual([
    "Shown",
    "word",
  ]);
});

test("counts a project's words", () => {
  const files = new Map([
    ["main.tex", String.raw`\section{é}One\input{two}`],
    ["two.tex", String.raw`Two \footnote{words}`],
  ]);

  expect(countWords(files, "main.tex")).toEqual({
    text: 2,
    headers: 1,
    captions: 1,
    total: 4,
    sections: [
      {
        path: "main.tex",
        line: 1,
        title: "é",
        level: 2,
        text: 2,
        headers: 1,
        captions: 1,
      },
    ],
    files: [
      { path: "main.tex", text: 1, headers: 1, captions: 0 },
      { path: "two.tex", text: 1, headers: 0, captions: 1 },
    ],
  });
  expect(countWords(files, "missing.tex").total).toBe(0);
});
