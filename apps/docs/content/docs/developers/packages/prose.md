---
title: "@texfolia/prose"
description: Extract a LaTeX document's prose, mapped to its source, for word counts and spell checking.
---

`@texfolia/prose` reads the prose of a LaTeX document and maps it to the source.
Word counts, spell checkers, and grammar checkers can work on plain text and
still point back at the right place in the `.tex` file, which `detex`,
`opendetex`, and `texcount` don't allow.

It is Texfolia's Rust LaTeX parser, the one behind the formatter and the linter,
compiled to WebAssembly. It has no dependencies.

## Install

`@texfolia/prose` isn't on npm yet. This is how it will install:

```sh
npm install @texfolia/prose
```

## Load the WebAssembly

Call `initProse()` and wait for it before anything else. Later calls reuse the
first one. To serve the module yourself, pass its URL, or the module itself:

```ts
import { initProse } from "@texfolia/prose";

await initProse({ wasmUrl: "/assets/prose_bg.wasm" });
```

The package exports the file as `@texfolia/prose/prose_bg.wasm`.

## Grammar checking

Grammar rules read sentences, not words. `runs()` splits a document into runs:
paragraphs, headings, captions and footnotes, list items, and table cells, each
as one line of plain text.

```ts
import { ProseDocument } from "@texfolia/prose";

const document = new ProseDocument(source);
for (const [index, run] of document.runs().entries())
  for (const lint of grammarChecker(run.text)) {
    const { from, to } = document.source(index, lint.from, lint.to);
    // from, to: the lint's range in `source`
  }
```

LaTeX is read the way it typesets: spacing and ties become one space,
punctuation is kept, `--` and `---` become dashes, and markup such as `\emph{`
disappears. Math becomes `X`, citations `[1]`, and references `1`, so the
sentence around them stays whole; their ranges are in `run.placeholders`. Labels
and index entries are left out.

`run.continued` is true when the run may start in lowercase, such as a list item
or the text after a footnote. A range inside text that isn't copied as is, such
as a word with an accent command or a placeholder, maps to all of that piece of
source; compare the source with the run's text before replacing it.

## Words

`extractProse` returns a file's words and, between them in source order, its
structure:

```ts
import { extractProse } from "@texfolia/prose";

const text = String.raw`\section{Intro}
A well-known caf\'e, see \ref{fig:a} and $x^2$. % comment`;

for (const item of extractProse(text, { mode: "check" }))
  if (item.type === "word")
    console.log(item.from, item.to, item.role, item.text);
// 9 14 headers Intro
// 16 17 text A
// 18 22 text well
// 23 28 text known
// 29 35 text café
// 37 40 text see
// 53 56 text and
```

| `type`     | Marks                                                             |
| ---------- | ----------------------------------------------------------------- |
| `word`     | A word                                                            |
| `section`  | A sectioning command, with its `level`, `title`, and `line`       |
| `include`  | `\input`, `\include`, or `\subfile`, with its `target` as written |
| `document` | `\begin{document}` (`open`) and `\end{document}`                  |
| `abstract` | The heading that `\begin{abstract}` typesets                      |

Each word has:

| Field      | Meaning                                                                                       |
| ---------- | --------------------------------------------------------------------------------------------- |
| `from`     | Start offset in the source, in UTF-16 code units like JavaScript strings and CodeMirror       |
| `to`       | End offset. Accent commands such as `caf\'e` stay inside the word.                            |
| `text`     | The word as it typesets: `na\"{\i}ve` is `naïve`                                              |
| `role`     | `text`, `headers` (section titles), `captions` (captions and footnotes), or `uncounted`       |
| `preamble` | The word is typeset from the preamble, such as `\title`, so it belongs to the document anyway |

The mode decides which words there are:

- **`count`** (the default) follows texcount's rules. Every word is reported
  whole, including hyphenated ones, wherever it is in the file.
- **`check`** is for spell checking. It also skips arguments that texcount
  counts but that hold keys, paths, units, or code (`\SI`, `\gls`,
  `\inputminted`, `\sisetup`, …), drops words outside the document body except
  those typeset from the preamble, and splits `well-known` and `e.g` into parts.

Both skip commands, math, comments, verbatim material, TikZ pictures, citation
keys, labels, and references. `runs()` always reads as `check` does.

## Files that change

Keep a `ProseDocument` for a file being edited and pass it each edit. It parses
again only what the edit can affect. The document lives in WebAssembly memory,
so dispose of it when the file closes.

```ts
document.replace(from, to, "inserted text");
document.runs();

document.dispose();
```

## Word counts

`countWords` totals a project from its main file, following `\input` and
`\include`. Like texcount, only the document body counts when the main file has
one. Headings and captions are counted separately, and float bodies and table
cells aren't counted.

```ts
import { countWords } from "@texfolia/prose";

const { total, text, headers, captions, sections, files } = countWords(
  new Map([
    ["main.tex", main],
    ["chapters/one.tex", chapter],
  ]),
  "main.tex",
);
```

## Your own macros

A macro that isn't known is dropped, and its arguments are read as prose. List
the ones whose arguments aren't, with `"prose"` or `"skip"` for each required
argument:

```ts
extractProse(text, {
  mode: "check",
  macros: {
    mycite: ["skip"],
    term: ["skip", "prose"],
  },
});
```

They replace built-in macros of the same name. Optional `[…]` arguments of
listed macros are skipped, and arguments after the listed ones are read as
prose.

## API reference

### `initProse(options?: ProseInitOptions): Promise<void>`

Loads the module. `wasmUrl` is where to load it from, and `wasmModule` the
bytes, a response, or a compiled `WebAssembly.Module`.

### `class ProseDocument`

`new ProseDocument(text: string, options?: ProseOptions)`. `ProseOptions` has
`mode` (`"count"` or `"check"`) and `macros`.

- `replace(from: number, to: number, insert: string): void` edits the text.
- `items(): ProseItem[]` returns the words and structure.
- `runs(): ProseRun[]` returns the prose as plain text. `ProseRun` is `{ text:
string; role: ProseRole; continued: boolean; from: number; to: number;
placeholders: number[] }`.
- `source(run: number, from: number, to: number): { from: number; to: number }`
  is the source of a range of a run's text, by the run's index in the last
  `runs()`.
- `dispose(): void` frees the document.

### `extractProse(text: string, options?: ProseOptions): ProseItem[]`

The items of a document read once.

### `countWords(files: Iterable<readonly [path: string, text: string]>, main: string): WordCount`

`WordCount` has `text`, `headers`, `captions`, `total`, `sections` (each with
`path`, `line`, `title`, `level`, and its own counts), and `files` (each with
`path` and its counts).
