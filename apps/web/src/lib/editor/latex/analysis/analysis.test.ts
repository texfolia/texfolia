import { expect, test } from "bun:test";

import { createAnalysisDocument } from "@texfolia/lint";

import { analyzeProject, fileSymbols, isTexPath } from "./analysis";
import { projectOutline } from "./outline";

function project(sources: Record<string, string>) {
  return new Map(
    Object.entries(sources).map(([path, text]) => [
      path,
      fileSymbols(
        path,
        text,
        isTexPath(path) ? createAnalysisDocument(text) : undefined,
      ),
    ]),
  );
}

test("reports problems between files, but not in comments", () => {
  const files = project({
    "main.tex": String.raw`\newcommand{\vect}[1]{#1}
\input{chapters/one} \cite{knuth} \cite{knuht} \ref{missing} % \ref{ignored}
\graphicspath{{images/}} \includegraphics{plot}`,
    "chapters/one.tex": String.raw`\label{one} \ref{one} \input{none}`,
    "refs.bib": "% @book{old, }\n@book{knuth, }\n@book{unused, }",
  });
  const { commands, citations, problems } = analyzeProject(
    files,
    [...files.keys(), "images/plot.png", "images/spare.png"],
    {},
  );

  expect(commands).toEqual([String.raw`\vect`]);
  expect(citations).toEqual(["knuth", "unused"]);
  expect(
    problems.map(({ code, path, line, column }) => [code, path, line, column]),
  ).toEqual([
    ["undefined-label", "main.tex", 2, 53],
    ["unknown-citation", "main.tex", 2, 41],
    ["missing-file", "chapters/one.tex", 1, 30],
    ["unused-bib-entry", "refs.bib", 3, 7],
    ["unused-image", "images/spare.png", 1, undefined],
  ]);
});

test("nests headings and follows includes from the main file", () => {
  const files = project({
    "main.tex": String.raw`\section{One}
\input{chapters/two}
\section[Short]{Last}`,
    "chapters/two.tex": String.raw`\subsection{Two} \input{three} \input{../main}`,
    "chapters/three.tex": String.raw`\subsubsection{Three}`,
    "unused.tex": String.raw`\section{Unused}`,
  });
  const titles = (entries: ReturnType<typeof projectOutline>): unknown[] =>
    entries.map(({ title, path, children }) => [title, path, titles(children)]);

  expect(titles(projectOutline(files, "main.tex"))).toEqual([
    [
      "One",
      "main.tex",
      [["Two", "chapters/two.tex", [["Three", "chapters/three.tex", []]]]],
    ],
    ["Short", "main.tex", []],
  ]);
});
