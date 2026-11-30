---
title: "@texfolia/latex-log"
description: Parse TeX, BibTeX, and Biber logs into structured diagnostics.
---

`@texfolia/latex-log` turns a LaTeX log into diagnostics: errors, warnings, bad
boxes, missing files, packages, fonts, and characters, and undefined references
and citations. Each one has its file and line when the log gives them.

It reads pdfLaTeX, XeLaTeX, and LuaLaTeX transcripts (`.log`), wrapped at TeX's
default 79 columns or not, with or without `-file-line-error`. It reads BibTeX
and Biber output (`.blg` or console) in the same pass. It has no dependencies.

## Install

```sh
npm install @texfolia/latex-log
```

## Usage

```ts
import { parseLatexLog, projectFileResolver } from "@texfolia/latex-log";

const diagnostics = parseLatexLog(log, {
  resolvePath: projectFileResolver(["main.tex", "chapters/intro.tex"], {
    mainFile: "main.tex",
  }),
  mainFile: "main.tex",
  hints: true,
});
```

```ts
[
  {
    severity: "error",
    kind: "error",
    source: "tex",
    message: "Undefined control sequence.",
    path: "chapters/intro.tex",
    line: 12,
    context: "This uses \\undefinedmacro{} here.",
    hint: "A command is misspelled, or the package that defines it isn't loaded. …",
  },
];
```

The same message reported twice, such as an error on the console and in the
transcript, is returned once.

## Mapping paths

TeX prints paths as it opened them: relative to the build folder, absolute, or
without their `.tex` extension. It also opens installed packages, whose messages
you usually don't want to point at a file.

`resolvePath(path)` maps each printed path to your own name for it, or returns
`undefined` for files you don't know. Messages from those files keep no `path`.
Without a resolver, paths are reported as printed, without quotes or a leading
`./`.

`projectFileResolver(paths, { mainFile })` builds a resolver from a project's
file list. It resolves paths relative to the main file's folder, absolute paths
inside a build folder, and paths without the `.tex` extension.

## Hints

With `hints: true`, common messages get a `hint`: a plain-language explanation
of what usually causes them. `hintFor(message)` returns the same hint for any
message.

## How it works

A transcript doesn't say which file a message is from. TeX prints `(` and a path
when it opens a file, and `)` when it closes it. The parser follows that stack,
ignoring parentheses in document text: an error's context lines and a bad box's
contents.

TeX also wraps lines at 79 columns by default, splitting paths and messages, and
LuaTeX wraps some lines at 80. The parser joins lines of that width before
parsing. To avoid wrapping altogether, run TeX with a larger `max_print_line`:

```sh
max_print_line=10000 latexmk -pdf main.tex
```

## API reference

### `parseLatexLog(log: string, options?: ParseLatexLogOptions): LatexLogDiagnostic[]`

| `ParseLatexLogOptions` field | Type                                    | Meaning                                                                                           |
| ---------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `resolvePath`                | `(path: string) => string \| undefined` | Maps printed paths to your names. See [Mapping paths](#mapping-paths).                            |
| `mainFile`                   | `string`                                | The path for messages whose file the log doesn't show, such as when its start was cut off         |
| `lineWidth`                  | `number \| false`                       | The column TeX wrapped at. Defaults to 79, unless a line is longer. `false` turns unwrapping off. |
| `hints`                      | `boolean`                               | Adds `hint` to common messages                                                                    |

### `LatexLogDiagnostic`

| Field      | Meaning                                                                                                                                               |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `severity` | `error`, `warning`, or `info` (underfull boxes)                                                                                                       |
| `kind`     | `error`, `warning`, `bad-box`, `missing-file`, `missing-package`, `missing-font`, `missing-character`, `undefined-reference`, or `undefined-citation` |
| `source`   | `tex`, `bibtex`, or `biber`                                                                                                                           |
| `message`  | The message on one line, with continuation lines such as `(hyperref)  …` joined                                                                       |
| `path`     | The file it's about, if the log says and the resolver accepts it                                                                                      |
| `line`     | The 1-based line, if the log says                                                                                                                     |
| `endLine`  | The end of a range, such as a bad box's paragraph                                                                                                     |
| `package`  | The package or class that reported it                                                                                                                 |
| `missing`  | The file, package, or font that TeX couldn't find                                                                                                     |
| `context`  | For TeX errors, the source line up to where TeX stopped                                                                                               |
| `hint`     | A plain-language explanation, with `hints: true`                                                                                                      |

The types of `severity`, `kind`, and `source` are exported as
`LatexLogSeverity`, `LatexLogKind`, and `LatexLogSource`.

### `projectFileResolver(paths: Iterable<string>, options?: ProjectFileResolverOptions): (path: string) => string | undefined`

`ProjectFileResolverOptions` has `mainFile`.

### `hintFor(message: string): string | undefined`
