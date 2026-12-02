// Writes the sources of the large documents (a thesis with errors, two with a
// bibliography, and a document with thousands of bad boxes) into
// documents/<name>/. The text is generated from a fixed seed, so every run
// writes the same files. generate-large.sh compiles them into large/.
//
//   bun documents.ts
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const root = join(import.meta.dir, "documents");

/** A small deterministic PRNG (mulberry32). */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const words = (
  "the of and a to in is that for it as was with be by on not this are " +
  "which from or have an they one had but at we can all there their been " +
  "model results method data analysis theorem proof function space " +
  "estimate boundary condition sequence converges approximation linear " +
  "operator measurement experiment sample distribution variance parameter " +
  "algorithm complexity network layer gradient optimisation équation café " +
  "naïve über façade rôle résumé Ångström"
).split(" ");

// Words TeX can't break, which make overfull lines.
const unbreakable = [
  "\\texttt{an\\_identifier\\_without\\_any\\_breakpoints}",
  "\\url{https://example.org/a/rather/long/path/that/never/breaks}",
  "Donaudampfschifffahrtsgesellschaftskapitänsmütze",
  "pneumonoultramicroscopicsilicovolcanoconiosis",
];

function writer(name: string) {
  const directory = join(root, name);
  rmSync(directory, { recursive: true, force: true });
  return (path: string, text: string) => {
    mkdirSync(dirname(join(directory, path)), { recursive: true });
    writeFileSync(join(directory, path), text);
  };
}

type Thesis = {
  name: string;
  chapters: number;
  /** Paragraphs per section; five sections per chapter. */
  paragraphs: number;
  bibliography: "biber" | "bibtex";
  entries: number;
  seed: number;
  /**
   * Chapters with errors. Any error stops latexmk before BibTeX or Biber, so
   * a thesis has either errors or bibliography output.
   */
  errors?: boolean;
  /** Adds an entry with a syntax error to the .bib file. */
  brokenEntry?: boolean;
};

/**
 * A thesis split into chapter files, with figures, tables, equations,
 * citations, a few undefined references and citations, some overfull lines and
 * two errors, so its log has the mix a real thesis's has.
 */
function thesis(options: Thesis) {
  const write = writer(options.name);
  const next = random(options.seed);
  const pick = <T>(items: readonly T[]) =>
    items[Math.floor(next() * items.length)]!;
  const key = (index: number) => `ref${index.toString().padStart(4, "0")}`;

  function paragraph(chapter: number, index: number) {
    const sentences: string[] = [];
    for (let s = 0; s < 6 + Math.floor(next() * 4); s++) {
      const length = 10 + Math.floor(next() * 14);
      const parts: string[] = [];
      for (let w = 0; w < length; w++) parts.push(pick(words));
      const roll = next();
      if (roll < 0.25)
        parts.push(`\\cite{${key(Math.floor(next() * options.entries))}}`);
      else if (roll < 0.3)
        parts.push(
          `(see Equation~\\eqref{eq:${chapter}-${Math.max(0, index - 1)}})`,
        );
      else if (roll < 0.302)
        parts.push(`\\ref{sec:missing-${chapter}-${index}}`);
      else if (roll < 0.304) parts.push(`\\cite{missing${chapter}x${index}}`);
      else if (roll < 0.32) parts.push(pick(unbreakable));
      const sentence = parts.join(" ");
      sentences.push(sentence[0]!.toUpperCase() + sentence.slice(1) + ".");
    }
    return sentences.join(" ");
  }

  const files: string[] = [];
  for (let chapter = 1; chapter <= options.chapters; chapter++) {
    const body: string[] = [
      `\\chapter{Chapter ${chapter} on ${pick(words)} ${pick(words)}}\\label{ch:${chapter}}`,
    ];
    let item = 0;
    for (let section = 1; section <= 5; section++) {
      body.push(
        `\\section{Section ${chapter}.${section}}\\label{sec:${chapter}-${section}}`,
      );
      for (let p = 0; p < options.paragraphs; p++, item++) {
        body.push(paragraph(chapter, item), "");
        const roll = next();
        if (roll < 0.15)
          body.push(
            "\\begin{equation}\\label{eq:" + `${chapter}-${item}}`,
            `  \\int_0^1 f_{${item}}(x)\\,\\mathrm{d}x = \\sum_{k=1}^{\\infty} \\frac{a_k}{k^{${(item % 5) + 2}}}`,
            "\\end{equation}",
            "",
          );
        else if (roll < 0.2)
          body.push(
            "\\begin{figure}[htbp]",
            "  \\centering",
            `  \\rule{${0.4 + next() * 0.5}\\linewidth}{4cm}`,
            `  \\caption{A figure about ${pick(words)}.}\\label{fig:${chapter}-${item}}`,
            "\\end{figure}",
            "",
          );
        else if (roll < 0.24)
          body.push(
            "\\begin{table}[htbp]",
            "  \\centering",
            "  \\begin{tabular}{lrrr}",
            "    \\toprule",
            "    Case & Mean & Variance & $n$ \\\\",
            "    \\midrule",
            ...Array.from(
              { length: 6 },
              (_, row) =>
                `    ${pick(words)} & ${(next() * 100).toFixed(2)} & ${(next() * 10).toFixed(3)} & ${row * 17 + 3} \\\\`,
            ),
            "    \\bottomrule",
            "  \\end{tabular}",
            `  \\caption{Results for ${pick(words)}.}\\label{tab:${chapter}-${item}}`,
            "\\end{table}",
            "",
          );
      }
    }
    if (options.errors)
      body.push(
        [
          "This line uses \\undefinedmacro{} by mistake.",
          "A stray subscript_in text.",
          "An unbalanced brace } here.",
          "A lonely alignment & here.",
          "\\begin{itemize}\\item An environment that ends wrongly.\\end{enumerate}",
        ][chapter % 5]!,
        "",
      );
    const file = `chapters/chapter${chapter.toString().padStart(2, "0")}.tex`;
    files.push(file);
    write(file, body.join("\n") + "\n");
  }

  const fields = (index: number) => {
    const year = 1950 + Math.floor(next() * 75);
    const author = `${pick(["Smith", "Müller", "García", "Nakamura", "Okafor", "Novák"])}, ${pick(["A.", "B.", "C.", "J.", "K."])}`;
    const title = `On the ${pick(words)} of ${pick(words)} ${pick(words)}`;
    // Some entries miss a field, so BibTeX and Biber warn about them.
    const journal = index % 23 === 0 ? "" : `Journal of ${pick(words)} studies`;
    return `@article{${key(index)},\n  author = {${author}},\n  title = {${title}},\n  journal = {${journal}},\n  year = {${year}},\n  volume = {${1 + (index % 40)}},\n  pages = {${index}--${index + 12}}\n}\n`;
  };
  const entries = Array.from({ length: options.entries }, (_, i) => fields(i));
  if (options.brokenEntry)
    entries.splice(
      options.entries - 3,
      0,
      `@article{broken,\n  title = {Broken}\n  author = {Nobody}\n}\n`,
    );
  write("references.bib", entries.join("\n"));

  const biber = options.bibliography === "biber";
  write(
    "main.tex",
    [
      "\\documentclass[11pt,a4paper]{report}",
      "\\usepackage[T1]{fontenc}",
      "\\usepackage{amsmath,amssymb}",
      "\\usepackage{graphicx}",
      "\\usepackage{booktabs}",
      "\\usepackage{url}",
      biber
        ? "\\usepackage[backend=biber,style=numeric]{biblatex}\n\\addbibresource{references.bib}"
        : "\\usepackage[numbers]{natbib}",
      "\\usepackage{hyperref}",
      "\\begin{document}",
      "\\title{A Generated Thesis}",
      "\\author{Texfolia}",
      "\\maketitle",
      "\\tableofcontents",
      "\\listoffigures",
      "\\listoftables",
      ...files.map((file) => `\\include{${file.replace(/\.tex$/, "")}}`),
      biber
        ? "\\printbibliography"
        : "\\bibliographystyle{plainnat}\n\\bibliography{references}",
      "\\end{document}",
      "",
    ].join("\n"),
  );
}

/**
 * Narrow two-column text with unbreakable words and \hbadness at 0, so TeX
 * reports nearly every line as an overfull or underfull box, with each box's
 * contents.
 */
function badBoxes() {
  const write = writer("bad-boxes");
  const next = random(7);
  const pick = <T>(items: readonly T[]) =>
    items[Math.floor(next() * items.length)]!;
  const body: string[] = [];
  for (let section = 1; section <= 160; section++) {
    body.push(`\\section{Section ${section}}`);
    for (let p = 0; p < 12; p++) {
      const parts: string[] = [];
      for (let w = 0; w < 90; w++)
        parts.push(next() < 0.04 ? pick(unbreakable) : pick(words));
      body.push(parts.join(" "), "");
    }
  }
  write(
    "main.tex",
    [
      "\\documentclass[twocolumn]{article}",
      "\\usepackage[T1]{fontenc}",
      "\\usepackage{url}",
      "\\hbadness=0",
      "\\vbadness=0",
      "\\begin{document}",
      ...body,
      "\\end{document}",
      "",
    ].join("\n"),
  );
}

thesis({
  name: "thesis-biber",
  chapters: 26,
  paragraphs: 13,
  bibliography: "biber",
  entries: 400,
  seed: 1,
});
thesis({
  name: "thesis-bibtex",
  chapters: 10,
  paragraphs: 13,
  bibliography: "bibtex",
  entries: 200,
  seed: 2,
  brokenEntry: true,
});
thesis({
  name: "thesis-errors",
  chapters: 26,
  paragraphs: 13,
  bibliography: "biber",
  entries: 400,
  seed: 3,
  errors: true,
});
badBoxes();
