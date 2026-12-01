// Compares the Rust/WASM extractor with the TypeScript one it replaced
// (test/reference) on the repository's .tex files and on fuzzed documents,
// including incremental updates against a fresh parse.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import * as next from "../src/index.js";
import * as reference from "./reference/index.js";

export type Mismatch = { what: string; text: string; detail?: string };

const tokens = [
  "word", "Café", "na\\\"{\\i}ve", "caf\\'e", "\\'{E}", "well-known", "e.g.", "don't", "it’s",
  "3.14", " ", " ", " ", "\n", "\n\n", "\t", "{", "}", "[", "]", "$", "$$", "\\(", "\\)", "\\[",
  "\\]", "%", "% comment\n", "\\\\", "\\%", "\\verb|x y|", "\\verb*+a+", "\\verb|open",
  "\\begin{document}", "\\end{document}", "\\begin{verbatim}", "\\end{verbatim}",
  "\\begin{figure}[h]", "\\end{figure}", "\\begin{tabular}{ll}", "\\end{tabular}", "&",
  "\\begin{equation}", "\\end{equation}", "\\begin{abstract}", "\\end{abstract}",
  "\\begin{minipage}{3cm}", "\\end{minipage}", "\\begin {itemize}", "\\item", "\\section",
  "\\section*", "\\subsection[Short]", "\\chapter", "\\paragraph", "\\caption", "\\footnote",
  "\\title", "\\author", "\\label", "\\ref", "\\cite", "\\citep[p.~3]", "\\nocite",
  "\\input", "\\input chapters/one ", "\\include", "\\subfile", "\\def\\x", "\\newcommand",
  "\\href", "\\url", "\\SI", "\\gls", "\\textbf", "\\emph", "\\mymacro", "\\multicolumn",
  "\\hyperref[x]", "\\newacronym", "\\@x", "\\a", "\\'", "\\\"", "\\~", "\\.", "\\=", "\\^",
  "\\`", "-", ".", ",", "'", "’", "é", "😀", "\ud800", "日本語", "١٢٣", " ", " ",
  "\\end", "\\begin", "{document}", "{abstract}", "{verbatim}", "\\documentclass{article}",
  "\\usepackage[utf8]{inputenc}", "\\Verbatim", "\\begin{lstlisting}", "\\end{lstlisting}",
  "\\begin{verbatim*}", "\\end{verbatim*}", "\\begin{comment}", "\\end{comment}",
];

function random(seed: number) {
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
  const mismatches: Mismatch[] = [];
  let expected: Record<string, string>;
  try {
    expected = results(reference, text);
  } catch {
    return []; // The reference overflowed its stack.
  }
  const actual = results(next as unknown as typeof reference, text);
  for (const key of Object.keys(expected))
    if (expected[key] !== actual[key])
      mismatches.push({
        what: key,
        text,
        detail: `expected ${expected[key]?.slice(0, 400)}\nactual   ${actual[key]?.slice(0, 400)}`,
      });
  // extractWords agrees with extractProse and decodeLatexWord.
  for (const mode of ["count", "check"] as const) {
    const { ranges, words } = next.extractWords(text, { mode });
    const spans = reference
      .extractProse(text, { mode })
      .flatMap((item) => (item.type === "prose" ? [item] : []));
    const got = JSON.stringify([[...ranges], words]);
    const want = JSON.stringify([
      spans.flatMap(({ from, to }) => [from, to]),
      spans.map(({ from, to }) =>
        reference.decodeLatexWord(text.slice(from, to)),
      ),
    ]);
    if (got !== want)
      mismatches.push({ what: `extractWords ${mode}`, text, detail: `${want}\n${got}` });
  }
  return mismatches;
}

/** Applies random edits to a document and compares it with a fresh parse. */
export function compareEdits(seed: number): Mismatch[] {
  const rand = random(seed * 7919);
  const mode = rand() < 0.5 ? "count" : "check";
  // Several documents joined by line breaks, so there are checkpoints to reuse.
  const parts = 1 + Math.floor(rand() * 12);
  let text = Array.from({ length: parts }, (_, i) => fuzzDocument(seed * 17 + i)).join("\n");
  const document = new next.ProseDocument(text, { mode });
  try {
    for (let step = 0; step < 8; step++) {
      const from = Math.floor(rand() * (text.length + 1));
      const to = Math.min(text.length, from + Math.floor(rand() * 20));
      const insert = fuzzDocument(seed * 31 + step).slice(0, Math.floor(rand() * 40));
      text = text.slice(0, from) + insert + text.slice(to);
      document.setText(text);
      const fresh = next.extractProse(text, { mode });
      const got = JSON.stringify(document.items());
      if (got !== JSON.stringify(fresh))
        return [{ what: `incremental ${mode}`, text, detail: `step ${step}\nwant ${JSON.stringify(fresh).slice(0, 600)}\ngot  ${got.slice(0, 600)}` }];
      if (mode === "count" && JSON.stringify(document.wordEvents()) !== JSON.stringify(next.wordEvents(text)))
        return [{ what: "incremental wordEvents", text }];
    }
  } finally {
    document.free();
  }
  return [];
}

export function texFiles(root: string): string[] {
  const files: string[] = [];
  for (const name of readdirSync(root)) {
    if (name === "node_modules" || name.startsWith(".") || name === "dist") continue;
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
  let failures: Mismatch[] = [];
  for (const file of files) failures.push(...compare(readFileSync(file, "utf8")));
  for (let seed = 1; seed <= count; seed++) {
    failures.push(...compare(fuzzDocument(seed)), ...compareEdits(seed));
    if (failures.length > 5) break;
  }
  for (const failure of failures.slice(0, 5))
    console.log(`\n--- ${failure.what}\n${JSON.stringify(failure.text)}\n${failure.detail ?? ""}`);
  console.log(`\n${files.length} files, ${count} fuzzed documents: ${failures.length ? `${failures.length}+ mismatches` : "identical"}`);
  process.exit(failures.length ? 1 : 0);
}
