---
title: "@texfolia/fmt"
description: The Texfolia LaTeX formatter, compiled to WebAssembly.
---

`@texfolia/fmt` runs Texfolia's LaTeX formatter as WebAssembly, with a typed
wrapper. It formats indentation, line wrapping, and optionally tables, in
browsers, Node, and Bun. It is the formatter `texfolia fmt` and the language
server run natively, written in Rust, and its settings are
[tex-fmt](https://github.com/WGUNDERWOOD/tex-fmt)'s, so a `tex-fmt.toml`
copies over unchanged.

## Install

```sh
npm install @texfolia/fmt
```

## Usage

```ts
import { formatLatex } from "@texfolia/fmt";

const { output, logs } = await formatLatex(
  "\\begin{itemize}\n\\item Hello\n\\end{itemize}\n",
  { tabsize: 2, wrap: true, wraplen: 80 },
);
```

The first call loads the WebAssembly module, and later calls reuse it. `logs`
holds the formatter's warnings, such as a line too long to wrap.

To format files from a terminal or CI, use the `texfolia fmt` command from
the [`texfolia`](/developers/packages/cli/) package, which reads
`texfolia.toml`.

In an editor, use `formatEdits` instead: it returns only the ranges that
change, so applying them keeps the cursor, selections, and undo history.

```ts
import { formatEdits } from "@texfolia/fmt";

const { edits } = await formatEdits(source, { tabsize: 2 });
// Sorted and non-overlapping, in UTF-16 offsets into `source`.
for (const { from, to, insert } of edits.toReversed()) {
  source = source.slice(0, from) + insert + source.slice(to);
}
```

## What formatting changes

Formatting changes only whitespace, plus the `% ` that starts the next line
when a long comment wraps, so it never changes what a document prints:

- It indents environments (list environments by two levels, with `\item`
  lines one back) and `{` `(` `[` brackets.
- It moves `\begin`, `\end`, `\item` and sectioning commands onto their own
  line, but only where the line break can't add a space to the output: where
  whitespace already separates them from the text before, in math mode,
  after a control word, or around commands that end a paragraph.
- It wraps lines longer than `wraplen` at the characters in `wrapChars`, never
  inside `\verb`-style arguments.
- With `formatTables`, it aligns the `&` of `tabular` environments and starts
  a new line after a `\\` that content follows.
- It removes trailing whitespace, turns tabs between words into spaces,
  collapses runs of blank lines into one, and ends the file with one line
  break.

It leaves alone verbatim environments, `\verb`, `\lstinline` and
`\mintinline` arguments, comments' own spacing, lines ending in
`% tex-fmt: skip`, and everything between `% tex-fmt: off` and
`% tex-fmt: on`. Formatting its output again changes nothing.

### Differences from tex-fmt

The output matches tex-fmt v0.5.7's for most documents. It differs where
tex-fmt's would change the printed document or format differently a second
time:

- tex-fmt splits lines such as `\makebox{\begin{tabular}` or
  `\textbf{\begin{tabular}…}`, which adds a space and can widen a table. This
  formatter doesn't split there.
- tex-fmt treats the `%` in `\\%` as escaped, and can wrap the comment after
  it into code. This formatter knows `\\` ends there, so the comment stays a
  comment.
- tex-fmt keeps lines that hold only spaces and removes them on a second run.
  This formatter treats them as blank lines right away.
- With `tabchar = "tab"`, tex-fmt keeps space indentation that happens to have
  the right width. This formatter indents with tabs.
- tex-fmt counts the trailing space before a line break, and expands tabs
  inside comments and verbatim environments. This formatter does neither.
- In tables, this formatter aligns only the `tabular`'s own `&`s, by character
  rather than byte, and starts a new row line only where `\\` is followed by
  content (not by a comment) outside braces.

## Loading the WebAssembly

By default, the module loads `fmt_bg.wasm` from next to itself. Vite and other
modern bundlers emit it as a hashed asset automatically, and Node and Bun read
it from disk.

To host the file elsewhere, or pass a module you've already compiled, create a
formatter with `createTexFmt`:

```ts
import { createTexFmt } from "@texfolia/fmt";

const formatter = createTexFmt({ wasmUrl: "/assets/fmt_bg.wasm" });
await formatter.init(); // Optional: load ahead of the first format.
const { output } = await formatter.format(source, { tabsize: 2 });
```

The package also exports the file as `@texfolia/fmt/fmt_bg.wasm`.

## API reference

### `formatLatex(input: string, options?: TexFmtOptions): Promise<TexFmtResult>`

`TexFmtResult` is `{ output: string; logs: string }`, where `logs` has one
warning per line, such as `Line 4: This line is too long and has nowhere to
wrap.` It rejects if an option is invalid.

### `formatEdits(input: string, options?: TexFmtOptions): Promise<FormatEditsResult>`

`FormatEditsResult` is `{ edits: FormatEdit[]; logs: string }`, and a
`FormatEdit` is `{ from: number; to: number; insert: string }`: replace `from`
to `to` (UTF-16 offsets into `input`) with `insert`. The edits are sorted and
don't overlap; there are none when `input` is already formatted.

### Options

Every formatting option of `texfolia.toml`'s `[fmt]` table has a typed field,
named after its key in camelCase. Leave a field out to use the default.

| `TexFmtOptions` field | `[fmt]` key      | Type                | Default        | Meaning                                                   |
| --------------------- | ---------------- | ------------------- | -------------- | --------------------------------------------------------- |
| `wrap`                | `wrap`           | `boolean`           | `true`         | Wrap long lines                                           |
| `wraplen`             | `wraplen`        | `number`            | `80`           | Line length for wrapping                                  |
| `wrapmin`             | `wrapmin`        | `number`            | `wraplen - 10` | Target minimum length of wrapped lines, at most `wraplen` |
| `tabsize`             | `tabsize`        | `number`            | `2`            | Indentation characters per level, 0 to 255                |
| `tabchar`             | `tabchar`        | `"space" \| "tab"`  | `"space"`      | Character to indent with, repeated `tabsize` times        |
| `formatTables`        | `format-tables`  | `boolean`           | `false`        | Align the columns of `tabular` environments               |
| `lists`               | `lists`          | `readonly string[]` | `[]`           | More environments formatted like `itemize`                |
| `verbatims`           | `verbatims`      | `readonly string[]` | `[]`           | More environments left exactly as written                 |
| `noIndentEnvs`        | `no-indent-envs` | `readonly string[]` | `[]`           | More environments whose bodies aren't indented            |
| `wrapChars`           | `wrap-chars`     | `readonly string[]` | `[" "]`        | Single characters after which lines may be wrapped        |
| `verbosity`           | `verbosity`      | `TexFmtVerbosity`   | `"warn"`       | Whether `logs` includes warnings                          |

- `wrapmin` defaults to `wraplen` when `wraplen` is under 50.
- `lists`, `verbatims` and `noIndentEnvs` add to the built-in environments:
  `itemize`, `enumerate`, `description`, `inlineroman` and `inventory` for
  lists, `verbatim`, `Verbatim`, `lstlisting`, `minted` and `comment` (and
  `verbatim*`, `BVerbatim`, `LVerbatim` and `alltt`) for verbatims, and
  `document` for no-indent environments.
- A non-empty `wrapChars` replaces the default, so include `" "` to keep
  wrapping at spaces. A line break after a character other than a space reads
  as a space, as in `,` followed by a new line, unless the engine ignores line
  breaks there (as xeCJK does between Chinese characters).
- `TexFmtVerbosity` is `"error"`, `"warn"`, `"info"` or `"trace"`, or the
  aliases `"quiet"` (`"error"`) and `"verbose"` (`"info"`). The formatter only
  reports warnings, so `"error"` and `"quiet"` leave `logs` empty.

Values that aren't valid, such as a `tabsize` over 255, a negative length, or
a `wrapChars` entry longer than one character, throw a `RangeError` before
anything is formatted.

### `createTexFmt(options?: TexFmtInitOptions)`

Returns `{ init(): Promise<void>; format(input, options?): Promise<TexFmtResult>; formatEdits(input, options?): Promise<FormatEditsResult> }`.

| `TexFmtInitOptions` field | Type                              | Meaning                                        |
| ------------------------- | --------------------------------- | ---------------------------------------------- |
| `wasmUrl`                 | `string \| URL`                   | Where to load `fmt_bg.wasm` from               |
| `wasmModule`              | `InitInput \| Promise<InitInput>` | Bytes, a `Response`, or a `WebAssembly.Module` |

### `initTexFmt(options?: TexFmtInitOptions): Promise<void>`

Loads the module. Safe to call more than once: later calls reuse the first.

### `texFmtOptionsFromConfig(config): TexFmtOptions`

Converts options under their config names, such as the `[fmt]` table of
[`texfolia.toml`](/developers/packages/latex/#texfoliatoml), into
`TexFmtOptions`. Other keys are left out, and values are checked when
formatting. `TexFmtConfig` is the type of such an object.

```ts
import { formatLatex, texFmtOptionsFromConfig } from "@texfolia/fmt";
import { parseConfig } from "@texfolia/lint";

const { config } = parseConfig(toml);
if (config) {
  const { output } = await formatLatex(
    source,
    texFmtOptionsFromConfig(config.fmt ?? {}),
  );
}
```

### `texFmtConfigKeys`

Maps each `TexFmtOptions` field to its `[fmt]` key, such as `noIndentEnvs` to
`no-indent-envs`.
