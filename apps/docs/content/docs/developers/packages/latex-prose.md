---
title: "@texfolia/latex-prose"
description: Extract a LaTeX document's prose with source ranges, for word counts and spell checking.
---

`@texfolia/latex-prose` extracts the words of a LaTeX document, each with its
range in the source. Word counts, spell checkers, and grammar checkers can work
on plain text and still point back at the right place in the `.tex` file, which
`detex`, `opendetex`, and `texcount` don't allow.

It has no dependencies.

## Install

`@texfolia/latex-prose` isn't on npm yet. This is how it will install:

```sh
npm install @texfolia/latex-prose
```

## Usage

```ts
import { decodeLatexWord, extractProse } from "@texfolia/latex-prose";

const text = String.raw`\section{Intro}
A well-known caf\'e, see \ref{fig:a} and $x^2$. % comment`;

for (const item of extractProse(text, { mode: "check" })) {
  if (item.type !== "prose") continue;
  console.log(
    item.from,
    item.to,
    item.role,
    decodeLatexWord(text.slice(item.from, item.to)),
  );
}
// 9 14 headers Intro
// 16 17 text A
// 18 22 text well
// 23 28 text known
// 29 35 text café
// 37 40 text see
// 53 56 text and
```

`extractProse` returns the file's words (`type: "prose"`) and, between them in
source order, its structure:

| `type`     | Marks                                                              |
| ---------- | ------------------------------------------------------------------ |
| `section`  | A sectioning command, with its `level`, `title`, and `line`        |
| `include`  | `\input`, `\include`, or `\subfile`, with its `target` as written  |
| `document` | `\begin{document}` and `\end{document}`                            |
| `heading`  | A heading the class typesets with no source text, such as Abstract |

Each word has:

| Field      | Meaning                                                                                       |
| ---------- | --------------------------------------------------------------------------------------------- |
| `from`     | Start offset in the source, in UTF-16 code units like JavaScript strings and CodeMirror       |
| `to`       | End offset. Accent commands such as `caf\'e` stay inside the word.                            |
| `role`     | `text`, `headers` (section titles), `captions` (captions and footnotes), or `uncounted`       |
| `preamble` | The word is typeset from the preamble, such as `\title`, so it belongs to the document anyway |

`decodeLatexWord` turns a word's source into the text it typesets: `na\"{\i}ve`
becomes `naïve`.

## Modes

- **`count`** (the default) follows texcount's rules. Every word is reported
  whole, including hyphenated ones, wherever it is in the file.
- **`check`** is for spell and grammar checking. It also skips arguments that
  texcount counts but that hold keys, paths, units, or code (`\SI`, `\gls`,
  `\inputminted`, `\sisetup`, …), drops words outside the document body except
  those typeset from the preamble, and splits `well-known` and `e.g` into parts.

Both skip commands, math (`$…$`, `\(…\)`, `\[…\]`, and math environments),
comments, verbatim material (`\verb`, `verbatim`, `lstlisting`, `minted`), TikZ
pictures, citation keys, labels, and references.

## Files that change

To extract a file again as it is edited, keep a `ProseDocument` for it and
pass each new text to `setText`. It parses again only the part of the file the
change can affect, usually a line or two, so updates take well under a
millisecond for most files and about one millisecond for a 700 KB thesis.

```ts
import { ProseDocument } from "@texfolia/latex-prose";

const prose = new ProseDocument(text, { mode: "check" });
const { ranges, words } = prose.words();

// After an edit:
prose.setText(newText);
prose.words(); // Only the changed words are decoded again.
```

`words()` returns the same words as `extractProse`, with `ranges` holding
each word's `from, to` pair and `words` its decoded text. `items()` returns
what `extractProse` would. For a single pass over a file, `extractWords(text,
options)` returns the same as `words()`.

## Word counts

`wordEvents(text)` folds one file's words into counts small enough to keep per
file. `countWords(events, mainFile)` totals a project from its main file,
following `\input` and `\include`. Like texcount, only the document body counts
when the main file has one. Headings and captions are counted separately, and
float bodies and table cells aren't counted.

```ts
import { countWords, wordEvents } from "@texfolia/latex-prose";

const events = new Map(
  sources.map(({ path, text }) => [path, wordEvents(text)]),
);
const { total, text, headers, captions, sections, files } = countWords(
  events,
  "main.tex",
);
```

Keep each file's `wordEvents` and recompute only the files that change. Pass
a `ProseDocument` in `count` mode instead of the text to recompute them
incrementally: `wordEvents(prose)`.

## Grammar checking

Grammar rules read sentences, not words. `proseRuns(document)` splits a
`check`-mode `ProseDocument` into runs: paragraphs, headings, captions and
footnotes, list items, and table cells, each as one line of plain text with a
map back to the source. Between words, LaTeX is read the way it typesets:
spacing and ties become one space, punctuation is kept, `--` and `---` become
dashes, and markup such as `\emph{` disappears. Math becomes `X`, citations
`[1]`, and references `1`, so the sentence around them stays whole; their
ranges are in `run.placeholders`. Labels and index entries are left out.

```ts
import {
  ProseDocument,
  proseRuns,
  proseRunSource,
} from "@texfolia/latex-prose";

const prose = new ProseDocument(text, { mode: "check" });
for (const run of proseRuns(prose))
  for (const lint of grammarChecker(run.text)) {
    const { from, to } = proseRunSource(run, lint.from, lint.to);
    // from, to: the lint's range in `text`
  }
```

`run.continued` is true when the run may start in lowercase, such as a list
item or the text after a footnote. A range inside text that isn't copied as is,
such as a decoded word or a placeholder, maps to that whole piece of source;
compare the source with the run's text before replacing it.

## Macro signatures

`macroSignatures` lists the macros whose arguments aren't all prose, with the
kind of each required argument: `prose`, `key`, `name`, `path`, `url`, `value`,
`options`, `code`, or `meta` (typeset text about the document, such as authors,
which texcount doesn't count). Signatures with `only: "check"` apply in check
mode only.

Add your own macros with `macros`. They replace built-in signatures of the same
name:

```ts
extractProse(text, {
  mode: "check",
  macros: {
    mycite: { arguments: ["key"] },
    term: { arguments: ["key", "prose"] },
  },
});
```

Optional `[…]` arguments of listed macros are skipped. Arguments after the
listed ones are read as prose. Macros that aren't listed are dropped, and their
arguments are read as prose.

## API reference

### `extractProse(text: string, options?: ProseOptions): ProseItem[]`

`ProseOptions` has `mode` (`"count"` or `"check"`) and `macros`
(`Record<string, MacroSignature>`). `ProseItem` is a `ProseSpan` (a word) or a
`ProseMarker` (structure).

### `extractWords(text: string, options?: ProseOptions): ProseWords`

`ProseWords` is `{ ranges: Uint32Array; words: string[] }`: each word's
`from, to` pair, and its decoded text.

### `class ProseDocument`

`new ProseDocument(text, options?)` takes the same options as `extractProse`.

- `setText(text: string): void` replaces the text, parsing again only what the
  change can affect.
- `items(): ProseItem[]` returns what `extractProse` would.
- `words(): ProseWords` returns what `extractWords` would.
- `text`, `mode`, and `reparsed` (how many characters the last `setText`
  parsed again) are read-only.

### `proseRuns(document: ProseDocument): ProseRun[]`

`ProseRun` is `{ text: string; role: ProseRole; continued: boolean; map:
number[]; placeholders: number[] }`. The document must be in `check` mode.

### `proseRunSource(run: ProseRun, from: number, to: number): { from: number; to: number }`

The source range of a range of `run.text`.

### `decodeLatexWord(source: string): string`

### `wordEvents(source: string | ProseDocument): WordEvent[]`

A `ProseDocument` must be in `count` mode.

### `countWords(events: ReadonlyMap<string, readonly WordEvent[]>, root: string | undefined): WordCount`

`WordCount` has `text`, `headers`, `captions`, `total`, `sections` (each with
`path`, `line`, `title`, `level`, and its own counts), and `files` (each with
`path` and its counts).

### `emptyWordCount: WordCount`

A count of zero, for use before the first result.

### `macroSignatures: Readonly<Record<string, MacroSignature>>`

`MacroSignature` is `{ arguments: readonly ArgumentKind[]; only?: "check" }`.

### `maskLatexSource(text: string): string`

Replaces comments and verbatim material with spaces, keeping every offset, so
other scans don't match inside them.

### `scanBalanced(source, start, open = "{", close = "}", unclosedToEnd = false): { text: string; end: number } | undefined`

Reads a balanced group starting at `start`, skipping escaped characters.

### `skipSpace(source: string, index: number): number`

### `resolveTexInclude(from: string, target: string, files: { has(path: string): boolean }): string | undefined`

Resolves an `\input` or `\include` target against a project's files, relative to
the project root or the including file's folder, adding `.tex` when needed.
