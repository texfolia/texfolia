import { expect, test } from "bun:test";

import type { AnalyzeResponse } from "../src/analysis";
import { projectOutline } from "../src/outline";
import { createProjectAnalysisWorker } from "../src/worker";

test("outline follows includes at their document position and nests headings across files", () => {
  const tree = projectOutline(
    new Map([
      [
        "main.tex",
        "\\part{A}\n\\section{First}\n\\input{chapters/intro}\n\\section*{Last}",
      ],
      [
        "chapters/intro.tex",
        "\\subsection[Short]{Long \\textbf{heading}}\n\\include{nested}\n\\input{main}",
      ],
      ["chapters/nested.tex", "\\subsubsection{Nested}"],
    ]),
    "main.tex",
  );

  expect(tree[0]?.title).toBe("A");
  expect(tree[0]?.children.map((entry) => entry.title)).toEqual([
    "First",
    "Last",
  ]);
  expect(tree[0]?.children[0]?.children[0]).toMatchObject({
    path: "chapters/intro.tex",
    line: 1,
    title: "Short",
    children: [{ path: "chapters/nested.tex", line: 1, title: "Nested" }],
  });
});

test("outline ignores comments and verbatim material while retaining heading line numbers", () => {
  const text =
    "% \\section{Comment}\n\\begin{verbatim}\n\\section{Code}\n\\end{verbatim}\n\\section{Real {nested} heading}\n\\input missing\n\\subsection{Child}";
  const tree = projectOutline(new Map([["main.tex", text]]), "main.tex");

  expect(tree).toHaveLength(1);
  expect(tree[0]).toMatchObject({
    title: "Real nested heading",
    line: 5,
    children: [{ title: "Child", line: 7 }],
  });
});

test("unbraced input and repeated includes retain document order without recursive cycles", () => {
  const tree = projectOutline(
    new Map([
      ["main.tex", "\\input intro\n\\input{intro}"],
      ["intro.tex", "\\section{Introduction}\n\\input{main}"],
    ]),
    "main.tex",
  );

  expect(tree.map((entry) => entry.title)).toEqual([
    "Introduction",
    "Introduction",
  ]);
  expect(projectOutline(new Map(), undefined)).toEqual([]);
});

test("analysis worker emits document outline incrementally via texfolia_core", () => {
  const responses: AnalyzeResponse[] = [];
  const worker = createProjectAnalysisWorker((response) =>
    responses.push(response),
  );
  try {
    worker.update({
      revision: 1,
      paths: ["main.tex", "chapters/intro.tex"],
      main: "main.tex",
      updates: [
        [
          "main.tex",
          "\\part{A}\n\\section{First}\n\\input{chapters/intro}\n\\section*{Last}",
        ],
        ["chapters/intro.tex", "\\subsection[Short]{Long \\textbf{heading}}\n"],
      ],
    });
    const first = responses.at(-1)?.outline;

    expect(first?.[0]?.title).toBe("A");
    expect(first?.[0]?.children.map((e) => e.title)).toEqual(["First", "Last"]);
    expect(first?.[0]?.children[0]?.children[0]).toMatchObject({
      path: "chapters/intro.tex",
      line: 1,
      title: "Short",
    });

    // Incremental update to an included file updates the outline without resending main.tex.
    worker.update({
      revision: 2,
      paths: ["main.tex", "chapters/intro.tex"],
      main: "main.tex",
      updates: [
        [
          "chapters/intro.tex",
          "\\subsection[Short]{Long \\textbf{heading}}\n\\subsubsection{Deep}\n",
        ],
      ],
    });

    expect(
      responses.at(-1)?.outline?.[0]?.children[0]?.children[0]?.children,
    ).toEqual([
      {
        path: "chapters/intro.tex",
        line: 2,
        title: "Deep",
        level: 4,
        children: [],
      },
    ]);
  } finally {
    worker.dispose?.();
  }
});
