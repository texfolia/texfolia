import { describe, expect, test } from "bun:test";

import {
  alignColumn,
  alignmentOf,
  deleteColumn,
  deleteRow,
  type Figure,
  type Grid,
  hasCaption,
  hasCells,
  hasRegularColumns,
  insertColumn,
  insertRow,
  isWidth,
  readCitation,
  readField,
  readFigure,
  readTable,
  setCell,
  type Table,
  writeCitation,
  writeField,
  writeFigure,
  writeTable,
} from "./objects";

const typed = (text: string) => ({ text, latex: false });

describe("text in a form", () => {
  test("is what LaTeX prints", () => {
    expect(readField(String.raw`50\% of $x_1$ \& more`)).toEqual(
      typed("50% of $x_1$ & more"),
    );
    expect(writeField(typed("50% of $x_1$ & more"))).toBe(
      String.raw`50\% of $x_1$ \& more`,
    );
  });

  test("stays LaTeX when it holds commands or an escaped dollar", () => {
    for (const source of [String.raw`\emph{A}`, String.raw`\$5 to \$6`, "a_b"])
      expect(readField(source)).toEqual({ text: source, latex: true });
  });
});

const figure = String.raw`\begin{figure}[htbp]
  \centering % keep me
  \includegraphics[width=0.8\textwidth, angle=90]{img/a}
  \caption{Growth of 5\%}
  \label{fig:a}
\end{figure}`;

const changed = (raw: string, changes: Partial<Figure>) =>
  writeFigure(raw, { ...readFigure(raw)!, ...changes });

describe("a figure", () => {
  test("is read, and written back unchanged", () => {
    const read = readFigure(figure)!;
    expect(read).toEqual({
      images: [{ path: "img/a", width: "80%" }],
      caption: typed("Growth of 5%"),
      label: "fig:a",
    });
    expect(writeFigure(figure, read)).toBe(figure);
  });

  test("changes only what was edited", () => {
    expect(
      changed(figure, {
        images: [{ path: "img/b.pdf", width: "50%" }],
        caption: typed("A & B"),
        label: "fig:b",
      }),
    ).toBe(
      figure
        .replace("0.8", "0.5")
        .replace("img/a", "img/b.pdf")
        .replace(String.raw`Growth of 5\%`, String.raw`A \& B`)
        .replace("fig:a", "fig:b"),
    );
  });

  test("gains and loses a width, a caption and a label", () => {
    const bare = "\\begin{figure}\n  \\includegraphics{a}\n\\end{figure}";
    const full = changed(bare, {
      images: [{ path: "a", width: "6cm" }],
      caption: typed("New"),
      label: "fig:new",
    });
    expect(full).toBe(
      "\\begin{figure}\n  \\includegraphics[width=6cm]{a}\n  \\caption{New}\\label{fig:new}\n\\end{figure}",
    );
    expect(
      changed(full, {
        images: [{ path: "a", width: "" }],
        caption: typed(""),
        label: "",
      }),
    ).toBe(bare);
    expect(
      changed(figure, { images: [{ path: "img/a", width: "" }] }),
    ).toContain("\\includegraphics[ angle=90]{img/a}");
  });

  test("a caption goes before the label that names it", () => {
    expect(
      changed("\\begin{figure}\n\\label{x}\n\\end{figure}", {
        caption: typed("C"),
      }),
    ).toBe("\\begin{figure}\n\\caption{C}\\label{x}\n\\end{figure}");
  });

  test("its parts keep their own captions", () => {
    const parts = String.raw`\begin{figure}
\begin{subfigure}{.5\linewidth}\includegraphics{a}\caption{A}\label{a}\end{subfigure}
\begin{subfigure}{.5\linewidth}\includegraphics{b}\caption{B}\end{subfigure}
\caption{Both}
\end{figure}`;
    expect(readFigure(parts)).toEqual({
      images: [
        { path: "a", width: "" },
        { path: "b", width: "" },
      ],
      caption: typed("Both"),
      label: "",
    });
  });

  test("LaTeX that leaves the caption is noticed", () => {
    const next = {
      ...readFigure(figure)!,
      caption: { text: "a}b", latex: true },
    };
    expect(hasCaption(writeFigure(figure, next), next)).toBe(false);
    const fine = { ...next, caption: { text: "\\emph{a}", latex: true } };
    expect(hasCaption(writeFigure(figure, fine), fine)).toBe(true);
  });

  test("a width is a share of the text or a length", () => {
    expect(["80%", "6cm", "", "1.5 in"].every(isWidth)).toBe(true);
    expect(["80", "wide", "6cm]"].some(isWidth)).toBe(false);
  });
});

const table = String.raw`\begin{table}
  \centering
  \begin{tabular}{l|p{2cm}r}
    \toprule
    Name & Notes & 50\% \\
    \midrule % data
    {a & b} & $x & y$ & 1 \\[2pt]
    c && 2
  \end{tabular}
\end{table}`;

const edited = (raw: string, change: (grid: Grid) => Grid) => {
  const read = readTable(raw)!;
  return writeTable(raw, { ...read, grid: change(read.grid!) });
};
const cells = (raw: string) =>
  readTable(raw)!.grid!.rows.map((row) => row.cells.map((c) => c.source));

describe("a table", () => {
  test("is read, and written back unchanged", () => {
    const read = readTable(table)!;
    expect(cells(table)).toEqual([
      ["Name", "Notes", String.raw`50\%`],
      ["{a & b}", "$x & y$", "1"],
      ["c", "", "2"],
    ]);
    expect(read.grid!.columns!.map(({ spec }) => spec)).toEqual([
      "l",
      "p{2cm}",
      "r",
    ]);
    expect(writeTable(table, read)).toBe(table);
  });

  test("a cell changes alone, with its text escaped", () => {
    expect(edited(table, (grid) => setCell(grid, 0, 1, typed("A & B")))).toBe(
      table.replace("Notes", String.raw`A \& B`),
    );
  });

  test("a bracket does not become the option of the row above", () => {
    const next = edited(table, (grid) => setCell(grid, 1, 0, typed("[1] x")));
    expect(cells(next)[1]![0]).toBe("{[}1] x");
  });

  test("rows are added and removed around the rules", () => {
    expect(edited(table, (grid) => insertRow(insertRow(grid, 3), 1)))
      .toBe(String.raw`\begin{table}
  \centering
  \begin{tabular}{l|p{2cm}r}
    \toprule
    Name & Notes & 50\% \\
    \midrule % data
     &  &  \\
    {a & b} & $x & y$ & 1 \\[2pt]
    c && 2 \\
     &  &  \\
  \end{tabular}
\end{table}`);
    const without = edited(table, (grid) => deleteRow(grid, 1));
    expect(without).toContain("\\midrule % data\n    c && 2");
    expect(cells(edited(table, (grid) => insertRow(grid, 3)))).toHaveLength(4);
  });

  test("columns are added, removed and aligned", () => {
    const added = edited(table, (grid) => insertColumn(grid, 3));
    expect(added).toContain("{l|p{2cm}rl}");
    expect(cells(added)[2]).toEqual(["c", "", "2", ""]);
    expect(edited(added, (grid) => deleteColumn(grid, 3))).toContain(
      "{l|p{2cm}r}",
    );
    const first = edited(table, (grid) => deleteColumn(grid, 0));
    expect(first).toContain("{p{2cm}r}");
    expect(cells(first)[0]).toEqual(["Notes", String.raw`50\%`]);

    const { grid } = readTable(table)!;
    expect(alignmentOf(grid!, 1)).toBeUndefined();
    expect(edited(table, (g) => alignColumn(g, 2, "center"))).toContain(
      "{l|p{2cm}c}",
    );
  });

  test("a bordered table keeps its borders", () => {
    const bordered =
      "\\begin{tabular}{|l|c|}\n\\hline\na & b \\\\ \\hline\n\\end{tabular}";
    expect(edited(bordered, (grid) => insertColumn(grid, 2))).toBe(
      "\\begin{tabular}{|l|c|l|}\n\\hline\na & b &  \\\\ \\hline\n\\end{tabular}",
    );
    expect(edited(bordered, (grid) => insertColumn(grid, 0))).toContain(
      "{|l|l|c|}",
    );
    expect(edited(bordered, (grid) => deleteColumn(grid, 0))).toContain(
      "{|c|}",
    );
  });

  test("columns stay as they are around merged cells", () => {
    const merged = readTable(
      String.raw`\begin{tabular}{ll}\multicolumn{2}{c}{x} \\ a & b\end{tabular}`,
    )!;
    expect(hasRegularColumns(merged.grid!)).toBe(false);
    expect(insertColumn(merged.grid!, 0)).toBe(merged.grid!);
  });

  test("a caption is added above the table, outside what wraps it", () => {
    const wrapped = String.raw`\begin{table}
  \resizebox{\linewidth}{!}{\begin{tabular}{l}a\end{tabular}}
\end{table}`;
    const next: Table = {
      ...readTable(wrapped)!,
      caption: typed("C"),
      label: "tab:c",
    };
    expect(writeTable(wrapped, next)).toBe(
      wrapped.replace(
        "\\resizebox",
        "\\caption{C}\\label{tab:c}\n  \\resizebox",
      ),
    );
  });

  test("cells that forms cannot show are left to the source", () => {
    for (const raw of [
      "\\begin{longtable}{l}a\\end{longtable}",
      "\\begin{tabular}{ll}a & % why\n b\\end{tabular}",
      "\\begin{tabular}{l}\\begin{tabular}{l}a\\end{tabular}\\end{tabular}",
    ])
      expect(readTable(raw)?.grid ?? null).toBeNull();
    // Unusual columns still have editable cells.
    const repeated = readTable("\\begin{tabular}{*{2}{c}}a & b\\end{tabular}")!;
    expect(repeated.grid!.columns).toBeNull();
    expect(repeated.grid!.rows).toHaveLength(1);
  });

  test("LaTeX that leaves its cell is noticed", () => {
    const read = readTable(table)!;
    const grid = setCell(read.grid!, 0, 0, { text: "a & b", latex: true });
    expect(hasCells(writeTable(table, { ...read, grid }), grid)).toBe(false);
    const fine = setCell(read.grid!, 0, 0, { text: "\\emph{a}", latex: true });
    expect(hasCells(writeTable(table, { ...read, grid: fine }), fine)).toBe(
      true,
    );
  });
});

describe("a citation", () => {
  test("is read, and written back unchanged", () => {
    const raw = String.raw`\citep*[see][p.~3]{a, b}`;
    const read = readCitation(raw)!;
    expect(read).toEqual({
      keys: ["a", "b"],
      before: typed("see"),
      after: typed("p.\u00A03"),
    });
    expect(writeCitation(raw, read)).toBe(raw);
    expect(writeCitation(raw, { ...read, keys: ["a", "c", "d"] })).toBe(
      String.raw`\citep*[see][p.~3]{a, c, d}`,
    );
    expect(writeCitation(raw, { ...read, before: typed("") })).toBe(
      String.raw`\citep*[p.~3]{a, b}`,
    );
  });

  test("gains notes that its command allows", () => {
    const plain = readCitation("\\cite{a}")!;
    expect(plain.before).toBeNull();
    expect(writeCitation("\\cite{a}", { ...plain, after: typed("p. 3") })).toBe(
      "\\cite[p. 3]{a}",
    );
    const natural = readCitation("\\citet{a}")!;
    expect(
      writeCitation("\\citet{a}", { ...natural, before: typed("see [1]") }),
    ).toBe("\\citet[{see [1]}][]{a}");
  });

  test("of several commands in one is left to the source", () => {
    expect(readCitation("\\cites{a}{b}")).toBeNull();
  });
});
