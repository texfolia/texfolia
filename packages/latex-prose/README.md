# @texfolia/latex-prose

Extracts the prose of a LaTeX document, with each word's range in the source.
Word counts, spell checking, grammar checking and other prose tools can read
plain text and still point back at the right place in the `.tex` file, which
`detex`, `opendetex` and `texcount` don't allow.

It has no dependencies and runs in browsers, workers, Node, Bun and Workers.

The package is part of [Texfolia](https://github.com/texfolia/texfolia) and is
not published to npm yet.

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
source order, its structure: `section`, `include` (`\input`, `\include`,
`\subfile`), `document` (`\begin{document}` and `\end{document}`) and `heading`
(a heading the class typesets with no source text, such as Abstract).

Each word has:

| Field      | Meaning                                                                                       |
| ---------- | --------------------------------------------------------------------------------------------- |
| `from`     | Start offset in the source (UTF-16, like JavaScript strings and CodeMirror)                   |
| `to`       | End offset; accent commands such as `caf\'e` stay inside the word                             |
| `role`     | `text`, `headers` (section titles), `captions` (captions, footnotes) or `uncounted`           |
| `preamble` | The word is typeset from the preamble, such as `\title`, so it belongs to the document anyway |

`decodeLatexWord` turns a word's source into the text it typesets: `na\"{\i}ve`
becomes `naïve`.

## Modes

- `count` (the default) follows texcount's rules. Every word is reported
  whole, including hyphenated ones, wherever it is in the file.
- `check` is for spell and grammar checking. It also skips arguments that
  texcount counts but that hold keys, paths, units or code (`\SI`, `\gls`,
  `\inputminted`, `\sisetup`…), drops words outside the document body except
  those typeset from the preamble, and splits `well-known` and `e.g` into parts.

Both skip commands, math (`$…$`, `\(…\)`, `\[…\]` and math environments),
comments, verbatim material (`\verb`, `verbatim`, `lstlisting`, `minted`),
TikZ pictures, citation keys, labels and references.

## Word counts

`wordEvents(text)` folds one file's words into counts small enough to keep per
file, and `countWords(events, mainFile)` totals a project from its main file,
following `\input` and `\include`. Like texcount, only the document body
counts when the main file has one; headings and captions are counted
separately, and float bodies and table cells are not counted.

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

## Macro signatures

`macroSignatures` lists the macros whose arguments are not all prose, with the
kind of each required argument: `prose`, `key`, `name`, `path`, `url`,
`value`, `options`, `code` or `meta` (typeset text about the document, such as
authors, which texcount doesn't count). Signatures with `only: "check"` apply
in check mode only. Pass more with `macros`; they replace built-in ones of the
same name.

```ts
extractProse(text, {
  mode: "check",
  macros: {
    mycite: { arguments: ["key"] },
    term: { arguments: ["key", "prose"] },
  },
});
```

Optional `[…]` arguments of listed macros are skipped. Macros that aren't
listed are dropped and their arguments are read as prose.

## Other helpers

- `maskLatexSource(text)` replaces comments and verbatim material with spaces,
  keeping every offset, so other scans don't match inside them.
- `scanBalanced`, `skipSpace` and `resolveTexInclude` are the small scanners
  the parser uses.

## Tests

```sh
bun test
```

## License

MIT
