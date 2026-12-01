// Compares the package with the implementation it replaced (test/reference):
// on the repository's .tex files, on fuzzed documents, and after random edits
// to a ProseDocument against a fresh parse.
//
//   bun run test/differential.ts [fuzzed documents]
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import * as next from "../src/index.js";
import * as reference from "./reference/index.js";

export type Mismatch = { what: string; text: string; detail?: string };

const tokens = [
  "word",
  "Café",
  'na\\"{\\i}ve',
  "caf\\'e",
  "\\'{E}",
  "well-known",
  "e.g.",
  "don't",
  "it’s",
  "3.14",
  " ",
  " ",
  " ",
  "\n",
  "\n\n",
  "\t",
  "{",
  "}",
  "[",
  "]",
  "$",
  "$$",
  "\\(",
  "\\)",
  "\\[",
  "\\]",
  "%",
  "% comment\n",
  "\\\\",
  "\\%",
  "\\verb|x y|",
  "\\verb*+a+",
  "\\verb|open",
  "\\begin{document}",
  "\\end{document}",
  "\\begin{verbatim}",
  "\\end{verbatim}",
  "\\begin{figure}[h]",
  "\\end{figure}",
  "\\begin{tabular}{ll}",
  "\\end{tabular}",
  "&",
  "\\begin{equation}",
  "\\end{equation}",
  "\\begin{abstract}",
  "\\end{abstract}",
  "\\begin{minipage}{3cm}",
  "\\end{minipage}",
  "\\begin {itemize}",
  "\\item",
  "\\section",
  "\\section*",
  "\\subsection[Short]",
  "\\chapter",
  "\\paragraph",
  "\\caption",
  "\\footnote",
  "\\title",
  "\\author",
  "\\label",
  "\\ref",
  "\\cite",
  "\\citep[p.~3]",
  "\\nocite",
  "\\input",
  "\\input chapters/one ",
  "\\include",
  "\\subfile",
  "\\def\\x",
  "\\newcommand",
  "\\href",
  "\\url",
  "\\SI",
  "\\gls",
  "\\textbf",
  "\\emph",
  "\\mymacro",
  "\\multicolumn",
  "\\hyperref[x]",
  "\\newacronym",
  "\\@x",
  "\\a",
  "\\'",
  '\\"',
  "\\~",
  "\\.",
  "\\=",
  "\\^",
  "\\`",
  "-",
  ".",
  ",",
  "'",
  "’",
  "é",
  "é",
  "😀",
  "\ud800",
  "日本語",
  "١٢٣",
  " ",
  " ",
  "\r\n",
  "\\end",
  "\\begin",
  "{document}",
  "{abstract}",
  "{verbatim}",
  "\\documentclass{article}",
  "\\usepackage[utf8]{inputenc}",
  "\\Verbatim",
  "\\begin{lstlisting}",
  "\\end{lstlisting}",
  "\\begin{verbatim*}",
  "\\end{verbatim*}",
  "\\begin{comment}",
  "\\end{comment}",
  "\\}",
  "\\{",
];

export function random(seed: number) {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 2 ** 32;
  };
}

export function fuzzDocument(seed: number) {
  const rand = random(seed);
  const length = Math.floor(rand() * 120);
  let text = "";
  for (let i = 0; i < length; i++)
    text += tokens[Math.floor(rand() * tokens.length)];
  return text;
}

const macros = {
  mymacro: { arguments: ["key", "prose"] },
  emph: { arguments: ["path"], only: "check" },
} as const;

/** Every exported result for one text, as JSON. */
function results(api: typeof reference, text: string) {
  const out: Record<string, string> = {};
  for (const mode of ["count", "check"] as const)
    for (const [name, options] of [
      ["", { mode }],
      ["+macros", { mode, macros }],
    ] as const) {
      const items = api.extractProse(text, options);
      out[`${mode}${name}`] = JSON.stringify(items);
      if (!name)
        out[`${mode}:decoded`] = JSON.stringify(
          items.flatMap((item) =>
            item.type === "prose"
              ? [api.decodeLatexWord(text.slice(item.from, item.to))]
              : [],
          ),
        );
    }
  out.wordEvents = JSON.stringify(api.wordEvents(text));
  out.mask = JSON.stringify(api.maskLatexSource(text));
  return out;
}

export function compare(text: string): Mismatch[] {
  let expected: Record<string, string>;
  try {
    expected = results(reference, text);
  } catch {
    return []; // Nested too deeply for the reference's recursion.
  }
  const actual = results(next as unknown as typeof reference, text);
  const mismatches: Mismatch[] = [];
  for (const key of Object.keys(expected))
    if (expected[key] !== actual[key])
      mismatches.push({
        what: key,
        text,
        detail: `expected ${expected[key]?.slice(0, 400)}\nactual   ${actual[key]?.slice(0, 400)}`,
      });
  for (const mode of ["count", "check"] as const) {
    const { ranges, words } = next.extractWords(text, { mode });
    const spans = reference
      .extractProse(text, { mode })
      .flatMap((item) => (item.type === "prose" ? [item] : []));
    const want = JSON.stringify([
      spans.flatMap(({ from, to }) => [from, to]),
      spans.map(({ from, to }) =>
        reference.decodeLatexWord(text.slice(from, to)),
      ),
    ]);
    const got = JSON.stringify([[...ranges], words]);
    if (got !== want)
      mismatches.push({
        what: `extractWords ${mode}`,
        text,
        detail: `${want}\n${got}`,
      });
  }
  return mismatches;
}

/**
 * Applies random edits to a ProseDocument and compares it with a fresh parse
 * after each one.
 */
export function compareEdits(seed: number): Mismatch[] {
  const rand = random(seed * 7919);
  const mode = rand() < 0.5 ? "count" : "check";
  // Several documents joined by line breaks, so there are checkpoints to reuse.
  const parts = 1 + Math.floor(rand() * 12);
  let text = Array.from({ length: parts }, (_, i) =>
    fuzzDocument(seed * 17 + i),
  ).join("\n");
  try {
    reference.extractProse(text);
  } catch {
    return [];
  }
  const document = new next.ProseDocument(text, { mode });
  // Read the words so the cache is exercised across edits.
  document.words();
  for (let step = 0; step < 8; step++) {
    const from = Math.floor(rand() * (text.length + 1));
    const to = Math.min(text.length, from + Math.floor(rand() * 20));
    const insert = fuzzDocument(seed * 31 + step).slice(
      0,
      Math.floor(rand() * 40),
    );
    text = text.slice(0, from) + insert + text.slice(to);
    try {
      reference.extractProse(text);
    } catch {
      return [];
    }
    document.setText(text);
    const want = reference.extractProse(text, { mode });
    const got = document.items();
    if (JSON.stringify(got) !== JSON.stringify(want))
      return [
        {
          what: `incremental ${mode}`,
          text,
          detail: `step ${step}\nwant ${JSON.stringify(want).slice(0, 600)}\ngot  ${JSON.stringify(got).slice(0, 600)}`,
        },
      ];
    const { words } = document.words();
    const decoded = want.flatMap((item) =>
      item.type === "prose"
        ? [reference.decodeLatexWord(text.slice(item.from, item.to))]
        : [],
    );
    if (JSON.stringify(words) !== JSON.stringify(decoded))
      return [{ what: `incremental words ${mode}`, text }];
    if (
      mode === "count" &&
      JSON.stringify(next.wordEvents(document)) !==
        JSON.stringify(reference.wordEvents(text))
    )
      return [{ what: "incremental wordEvents", text }];
  }
  return [];
}

export function texFiles(root: string): string[] {
  const files: string[] = [];
  for (const name of readdirSync(root)) {
    if (
      name === "node_modules" ||
      name.startsWith(".") ||
      name === "dist" ||
      name === "out"
    )
      continue;
    const path = join(root, name);
    if (statSync(path).isDirectory()) files.push(...texFiles(path));
    else if (/\.(tex|ltx)$/.test(name)) files.push(path);
  }
  return files;
}

if (import.meta.main) {
  const count = Number(process.argv[2] ?? 20000);
  const root = new URL("../../..", import.meta.url).pathname;
  const files = texFiles(root);
  const failures: Mismatch[] = [];
  for (const file of files)
    failures.push(...compare(readFileSync(file, "utf8")));
  for (let seed = 1; seed <= count && failures.length < 5; seed++)
    failures.push(...compare(fuzzDocument(seed)), ...compareEdits(seed));
  for (const failure of failures.slice(0, 5))
    console.log(
      `\n--- ${failure.what}\n${JSON.stringify(failure.text)}\n${failure.detail ?? ""}`,
    );
  console.log(
    `\n${files.length} files, ${count} fuzzed documents and edit sequences: ${failures.length ? `${failures.length}+ mismatches` : "identical"}`,
  );
  process.exit(failures.length ? 1 : 0);
}
