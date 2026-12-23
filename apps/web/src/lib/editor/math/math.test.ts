import { expect, test } from "bun:test";

import { extractLatexMacros } from "./math";

test("reads the macros a document defines for the math renderer", () => {
  expect(
    extractLatexMacros(String.raw`\newcommand{\R}{\mathbb{R}}
\newcommand\norm[1]{\lVert #1 \rVert}
\renewcommand* {\vec} [1]
  {\mathbf{#1}}
\DeclareMathOperator*{\argmax}{arg\,max}\DeclareMathOperator{\sgn}{sgn}
% \newcommand{\ignored}{x}
\newcommand{\optional}[2][x]{#1#2}
\newcommand{\unfinished}`),
  ).toEqual({
    "\\R": "\\mathbb{R}",
    "\\norm": "\\lVert #1 \\rVert",
    "\\vec": "\\mathbf{#1}",
    "\\argmax": "\\operatorname*{arg\\,max}",
    "\\sgn": "\\operatorname{sgn}",
  });
});
