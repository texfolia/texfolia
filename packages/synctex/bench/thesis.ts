// Writes a thesis-like LaTeX document: chapters of paragraphs, sections,
// equations, lists, tables, footnotes and figures, about 25 pages each. The
// text is generated, so it is the same on every run.
//
//   bun bench/thesis.ts <out dir> <chapters>
import { mkdir, rm } from "node:fs/promises";

const [dir, chapterCount = "12"] = process.argv.slice(2);
if (!dir) throw new Error("Usage: bun bench/thesis.ts <out dir> <chapters>");
const out = `${dir}/`;
await rm(out, { recursive: true, force: true });
await mkdir(`${out}chapters`, { recursive: true });

let seed = 42;
const random = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
const pick = <T>(items: T[]) => items[Math.floor(random() * items.length)]!;
const words =
  "the of a model data result method analysis value system function structure measure theory sample error process approach effect parameter section table figure across between within under over against toward each every most several many these those which while where because although therefore however moreover thus indeed observe consider derive estimate compare propose assume show find report describe".split(
    " ",
  );
const sentence = () => {
  const length = 8 + Math.floor(random() * 14);
  const text = Array.from({ length }, () => pick(words)).join(" ");
  return `${text[0]!.toUpperCase()}${text.slice(1)}.`;
};
// A paragraph as TeX source: a few sentences per source line.
const paragraph = () =>
  Array.from({ length: 3 + Math.floor(random() * 5) }, () =>
    [sentence(), sentence()].join(" "),
  ).join("\n");

const chapters: string[] = [];
for (let c = 1; c <= Number(chapterCount); c++) {
  const lines = [`\\chapter{Chapter ${c}}`];
  for (let s = 1; s <= 6; s++) {
    lines.push(`\\section{Section ${c}.${s}}`, "");
    for (let p = 0; p < 9; p++) {
      lines.push(paragraph());
      const extra = random();
      if (extra < 0.12)
        lines.push(
          "\\begin{equation}",
          `  f_{${p}}(x) = \\sum_{k=1}^{n} \\frac{x^k}{k!} + \\int_0^1 g(t)\\,dt`,
          "\\end{equation}",
        );
      else if (extra < 0.2)
        lines.push(
          "\\begin{itemize}",
          ...Array.from({ length: 3 }, () => `  \\item ${sentence()}`),
          "\\end{itemize}",
        );
      else if (extra < 0.25)
        lines.push(
          "\\begin{table}[h]",
          "  \\centering",
          "  \\begin{tabular}{lrr}",
          ...Array.from(
            { length: 4 },
            (_, r) => `    Row ${r} & ${r * 3} & ${r * 7} \\\\`,
          ),
          "  \\end{tabular}",
          `  \\caption{${sentence()}}`,
          "\\end{table}",
        );
      else if (extra < 0.3)
        lines.push(
          "\\begin{figure}[h]",
          "  \\centering",
          "  \\rule{6cm}{3cm}",
          `  \\caption{${sentence()}}`,
          "\\end{figure}",
        );
      else if (extra < 0.4) lines.push(`Note.\\footnote{${sentence()}}`);
      lines.push("");
    }
  }
  const name = `chapters/chapter${String(c).padStart(3, "0")}`;
  await Bun.write(`${out}${name}.tex`, `${lines.join("\n")}\n`);
  chapters.push(`\\include{${name}}`);
}
await Bun.write(
  `${out}main.tex`,
  [
    "\\documentclass[12pt]{report}",
    "\\usepackage{amsmath}",
    "\\begin{document}",
    "\\tableofcontents",
    ...chapters,
    "\\end{document}",
    "",
  ].join("\n"),
);
console.log(out);
