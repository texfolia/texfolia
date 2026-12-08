import { expect, test } from "bun:test";

import { ProseDocument, proseRuns, proseRunSource } from "../src/index.js";

const runs = (text: string) =>
  proseRuns(new ProseDocument(text, { mode: "check" }));
const texts = (text: string) => runs(text).map((run) => run.text);

test("reads paragraphs, headings and footnotes as runs", () => {
  const source = String.raw`\documentclass{article}
\title{A Study}
\begin{document}
\section{Introduction}
This is a \emph{well-known} caf\'e,
see Figure~\ref{fig:a}.% comment
Pages 1--5 are good---really.

New paragraph\footnote{A note.} and more.
\end{document}`;

  expect(
    runs(source).map(({ text, role, continued }) => [text, role, continued]),
  ).toEqual([
    ["A Study", "headers", false],
    ["Introduction", "headers", false],
    [
      "This is a well-known café, see Figure 1. Pages 1–5 are good—really.",
      "text",
      false,
    ],
    ["New paragraph", "text", false],
    ["A note.", "captions", true],
    ["and more.", "text", true],
  ]);
});

test("math, citations and references become placeholders", () => {
  const [run] = runs(String.raw`\begin{document}
Let $x^2$ and \(y\) be as in \cite[p.~5]{knuth} and \eqref{eq}, so
\begin{equation} a = b \end{equation}
holds.\label{s}\index{x}
\end{document}`);

  expect(run?.text).toBe("Let X and X be as in [1] and 1, so X holds.");
  // An index entry's words are not part of the sentence.
  expect(
    runs(String.raw`\begin{document}
A word\index{word entry} here.
\end{document}`).map(({ text }) => text),
  ).toEqual(["A word", "word entry here."]);

  const placeholders = [];
  for (let i = 0; i < (run?.placeholders.length ?? 0); i += 2)
    placeholders.push(
      run?.text.slice(run.placeholders[i], run.placeholders[i + 1]),
    );

  expect(placeholders).toEqual(["X", "X", "[1]", "1", "X"]);
});

test("list items, environments and table cells start new runs", () => {
  expect(
    texts(String.raw`\begin{document}
Before the list:
\begin{itemize}
  \item using foo;
  \item using bar.
\end{itemize}
\begin{tabular}{ll}
One cell & two cell \\
\end{tabular}
\end{document}`),
  ).toEqual([
    "Before the list:",
    "using foo;",
    "using bar.",
    "One cell",
    "two cell",
  ]);
});

test("maps text ranges back to the source", () => {
  const source = String.raw`\begin{document}
A \textbf{caf\'e}  is   \emph{very} nice.
\end{document}`;
  const [run] = runs(source);

  expect(run?.text).toBe("A café is very nice.");

  const at = (word: string) => {
    const from = run?.text.indexOf(word) ?? -1;
    const range = proseRunSource(run!, from, from + word.length);
    return source.slice(range.from, range.to);
  };

  // Decoded words map to their whole source.
  expect(at("café")).toBe(String.raw`caf\'e`);
  expect(at("caf")).toBe(String.raw`caf\'e`);
  // Copied text maps exactly; markup inside a range comes with it.
  expect(at("very")).toBe("very");
  expect(at("nice.")).toBe("nice.");
  expect(at("is very")).toBe(String.raw`is   \emph{very`);
  expect(proseRunSource(run!, 2, 2)).toEqual({
    from: source.indexOf("caf"),
    to: source.indexOf("caf"),
  });
});

test("needs a document in check mode", () => {
  expect(() => proseRuns(new ProseDocument("text"))).toThrow("check mode");
});

test("incremental proseRuns matches a fresh parse across varied edits", () => {
  const sections: string[] = [
    String.raw`\documentclass{article}`,
    String.raw`\title{Incremental Prose Study}`,
    String.raw`\begin{document}`,
  ];
  for (let i = 0; i < 30; i++) {
    sections.push(
      String.raw`\section{Section ${i}}`,
      `This is paragraph ${i} with \\emph{well-known} caf\\'e, $x_${i} + y$ and \\cite{ref${i}}.\n`,
      `Second paragraph ${i} with\\footnote{A footnote ${i}.} continuation.\n`,
      String.raw`\begin{itemize}
  \item First item ${i};
  \item Second item ${i}.
\end{itemize}`,
    );
  }
  sections.push(String.raw`\end{document}`);
  let text = sections.join("\n\n");
  const doc = new ProseDocument(text, { mode: "check" });

  const check = () => {
    const incremental = proseRuns(doc);
    const fresh = proseRuns(new ProseDocument(text, { mode: "check" }));

    expect(incremental).toEqual(fresh);
  };

  check();

  const edits: Array<(s: string) => string> = [
    (s) => s.replace("paragraph 15", "paragraph 15x"),
    (s) => s.replace("Second paragraph 10 with", "Second\n\nparagraph 10 with"),
    (s) => s.replace("Second\n\nparagraph 10 with", "Second paragraph 10 with"),
    (s) => s.replace("paragraph 20", "\\subsection{Added}\n\nparagraph 20"),
    (s) => s.replace("Incremental Prose Study", "Updated Title"),
    (s) => s.replace("A footnote 5.", "An edited footnote 5!"),
    (s) => s.replace("caf\\'e, $x_8", "% masked\ncaf\\'e, $x_8"),
    (s) =>
      s.replace(
        String.raw`\begin{itemize}
  \item First item 12;
  \item Second item 12.
\end{itemize}`,
        "",
      ),
    (s) =>
      s.replace(
        "\\end{document}",
        "Trailing paragraph with \\ref{sec:end}.\n\n\\end{document}",
      ),
    (s) => `${s}\n% trailing comment\n`,
  ];

  for (const edit of edits) {
    text = edit(text);
    doc.setText(text);
    check();
  }
});
