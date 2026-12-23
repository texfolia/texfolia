import { describe, expect, test } from "bun:test";

import { parseLatex } from "./parse";
import { latexSchema } from "./schema";
import { serializeLatex, serializeLatexWithMap } from "./serialize";

const article = String.raw`\documentclass{article}
\usepackage{amsmath} % math
\begin{document}
\maketitle

\section{Intro}\label{sec:intro}
Hello \textbf{bold \emph{both}} and $x^2$ with 50\% off~now.
See \cite[p.~2]{knuth} and Figure~\ref{fig:a}. Visit \href{https://a.com/x\#y}{site}.
% a comment line
More text\\ new line.

\begin{itemize}
  \item First \textit{item}
  \item Second
  \begin{enumerate}
    \item nested
  \end{enumerate}
\end{itemize}

\begin{equation}
  E = mc^2
\end{equation}

\begin{figure}[htbp]
  \centering
  \caption{A}\label{fig:a}
\end{figure}

\begin{quote}
Quoted text.
\end{quote}
\end{document}
`;

/** A compact outline: block types, and inline kinds. */
function outline(source: string) {
  const doc = parseLatex(source);
  const lines: string[] = [];
  doc.descendants((node, _pos, parent) => {
    if (node.isText) return false;
    if (node.type.name === "latex") lines.push(`latex:${node.attrs.kind}`);
    else if (node.type.name === "rawBlock")
      lines.push(`raw:${node.attrs.kind}`);
    else if (parent === doc || node.isBlock) lines.push(node.type.name);
    return true;
  });
  return lines;
}

describe("parseLatex", () => {
  test("keeps an inline document body editable without inserting line breaks", () => {
    const source = String.raw`\documentclass{article}\begin{document}Hello.\end{document}`;
    const doc = parseLatex(source);

    expect(outline(source)).toEqual(["raw:preamble", "paragraph", "raw:end"]);
    expect(doc.child(1).textContent).toBe("Hello.");
    expect(serializeLatex(doc)).toBe(source);
  });

  test("keeps the source exactly", () => {
    expect(serializeLatex(parseLatex(article))).toBe(article);
  });

  test("models the text it understands", () => {
    const doc = parseLatex(article);
    const blocks = doc.content.content.map((node) =>
      node.type.name === "rawBlock" ? `raw:${node.attrs.kind}` : node.type.name,
    );

    expect(blocks).toEqual([
      "raw:preamble",
      "raw:command",
      "heading",
      "paragraph",
      "list",
      "mathBlock",
      "raw:figure",
      "environment",
      "raw:end",
    ]);

    const paragraph = doc.child(3);

    expect(paragraph.textContent).toContain("50% off\u00A0now.");

    const kinds: string[] = [];
    paragraph.forEach((node) => {
      if (node.type.name === "latex") kinds.push(String(node.attrs.kind));
    });

    expect(kinds).toEqual([
      "math",
      "newline",
      "cite",
      "ref",
      "newline",
      "comment",
      "newline",
      "linebreak",
    ]);

    const heading = doc.child(2);

    expect(heading.attrs.suffix).toBe("\\label{sec:intro}");
    expect(heading.textContent).toBe("Intro");
  });

  test("nests lists", () => {
    expect(
      outline(
        "\\begin{itemize}\n  \\item a\n  \\begin{enumerate}\n    \\item b\n  \\end{enumerate}\n  \\item c\n\\end{itemize}\n",
      ),
    ).toEqual([
      "list",
      "item",
      "paragraph",
      "list",
      "item",
      "paragraph",
      "item",
      "paragraph",
    ]);
  });

  test("keeps formatting it cannot nest as raw source", () => {
    const source = "Text \\emph{\\textbf{x} y}";
    const doc = parseLatex(source);

    expect(serializeLatex(doc)).toBe(source);
    expect(outline(source)).toEqual(["paragraph", "latex:raw"]);
  });

  test("reads options after a bracket that is only text", () => {
    const source = "On [0,1) see \\cite[p.~2]{k} and \\textbf{a}[b].";

    expect(outline(source)).toEqual(["paragraph", "latex:cite"]);
    expect(parseLatex(source).textContent).toBe("On [0,1) see  and a[b].");
  });

  test("keeps an unclosed environment's line raw", () => {
    const source = "\\begin{itemize}\n\\item One\n\nText.\n";

    expect(serializeLatex(parseLatex(source))).toBe(source);
    expect(outline(source)[0]).toBe("raw:environment");
  });

  test("handles empty and blank files", () => {
    for (const source of ["", "\n", "  \n\n", "\n\nText", "%"])
      expect(serializeLatex(parseLatex(source))).toBe(source);
  });

  test("keeps verbatim text as it is", () => {
    const source =
      "\\begin{verbatim}\n50% {unbalanced \\end{itemize}\n\\end{verbatim}\nText \\verb|%{| more.\n";

    expect(serializeLatex(parseLatex(source))).toBe(source);
  });
});

/** Seeded, so a failure repeats. */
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
  "\\",
  "{",
  "}",
  "[",
  "]",
  "$",
  "$$",
  "%",
  "&",
  "#",
  "_",
  "^",
  "~",
  "*",
  "\\\\",
  "\\textbf{",
  "\\emph{",
  "\\href{u}{",
  "\\section{",
  "\\section*",
  "\\item ",
  "\\begin{itemize}",
  "\\end{itemize}",
  "\\begin{equation}",
  "\\end{equation}",
  "\\begin{quote}",
  "\\end{quote}",
  "\\begin{document}",
  "\\end{document}",
  "\\cite{k}",
  "\\ref{",
  "\\[",
  "\\]",
  "\\(",
  "\\verb|",
  "\\label{x}",
  "\\'e",
  "\u00A0",
  "\r\n",
];

describe("parseLatex on random source", () => {
  test("always serializes back to the same source", () => {
    const next = random(507);
    let raw = 0;
    for (let round = 0; round < 3000; round++) {
      let source = "";
      const length = Math.floor(next() * 40);
      for (let index = 0; index < length; index++)
        source += pieces[Math.floor(next() * pieces.length)];
      const doc = parseLatex(source);

      expect(serializeLatex(doc)).toBe(source);

      if (doc.firstChild?.attrs.kind === "source") raw++;
    }

    // Keeping a whole file raw is the last resort.
    expect(raw).toBeLessThan(300);
  });
});

describe("serializeLatex after edits", () => {
  test("escapes typed text so it reads back the same", () => {
    const typed = "100% of $5 & #1 {x} a_b ^ ~ \\ done";
    const withText = latexSchema.nodes.doc!.create(null, [
      latexSchema.nodes.paragraph!.create(
        { gap: "\n" },
        latexSchema.text(`Before.${typed}`),
      ),
    ]);
    const source = serializeLatex(withText);

    expect(source).toContain("100\\% of \\$5 \\& \\#1 \\{x\\} a\\_b");
    expect(parseLatex(source).textContent).toBe(`Before.${typed}`);
  });

  test("separates text typed after a bare command", () => {
    const built = latexSchema.nodes.doc!.create(null, [
      latexSchema.nodes.paragraph!.create({ gap: "" }, [
        latexSchema.nodes.latex!.create({ kind: "raw", raw: "\\LaTeX" }),
        latexSchema.text("ish"),
      ]),
    ]);

    expect(serializeLatex(built)).toBe("\\LaTeX{}ish");
  });

  test("keeps new paragraphs apart", () => {
    const doc = latexSchema.nodes.doc!.create(null, [
      latexSchema.nodes.paragraph!.create({ gap: "\n" }, latexSchema.text("a")),
      latexSchema.nodes.paragraph!.create({ gap: "\n" }, latexSchema.text("b")),
    ]);
    const source = serializeLatex(doc);

    expect(source).toBe("a\n\nb\n");
    expect(parseLatex(source).childCount).toBe(2);
  });

  test("maps positions to source offsets and back", () => {
    const source = "\\section{Title}\nSome \\textbf{bold} 50\\% text.\n";
    const doc = parseLatex(source);
    const { text, map } = serializeLatexWithMap(doc);

    expect(text).toBe(source);

    // Every character of plain text maps both ways.
    doc.descendants((node, pos) => {
      if (!node.isText) return true;
      const value = node.text ?? "";
      for (let index = 0; index < value.length; index++) {
        const offset = map.toSource(pos + index);
        const char = value[index];
        if (char === "%") expect(source.slice(offset, offset + 2)).toBe("\\%");
        else expect(source[offset]).toBe(char);

        expect(map.toPosition(offset)).toBe(pos + index);
      }
      return false;
    });
  });
});
