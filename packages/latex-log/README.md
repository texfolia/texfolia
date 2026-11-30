# @texfolia/latex-log

Parses LaTeX logs into structured diagnostics: errors, warnings, bad boxes,
missing files, packages and fonts, and undefined references and citations, each
with its file and line where the log gives them.

It reads pdfLaTeX, XeLaTeX and LuaLaTeX transcripts (`.log`), wrapped at TeX's
default 79 columns or not, with or without `-file-line-error`, and BibTeX and
Biber output (`.blg` or console) in the same pass. It has no dependencies and
runs in browsers, Node, Bun and Workers.

The package is part of [Texfolia](https://github.com/texfolia/texfolia) and is
not published to npm yet.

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

## Diagnostics

| Field      | Meaning                                                                                                                                              |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `severity` | `error`, `warning` or `info` (underfull boxes)                                                                                                       |
| `kind`     | `error`, `warning`, `bad-box`, `missing-file`, `missing-package`, `missing-font`, `missing-character`, `undefined-reference` or `undefined-citation` |
| `source`   | `tex`, `bibtex` or `biber`                                                                                                                           |
| `message`  | The message on one line, with continuation lines such as `(hyperref)  …` joined                                                                      |
| `path`     | The file it is about, if the log says and the resolver accepts it                                                                                    |
| `line`     | The 1-based line, if the log says; `endLine` ends a range such as a bad box's paragraph                                                              |
| `package`  | The package or class that reported it                                                                                                                |
| `missing`  | The file, package or font that TeX could not find                                                                                                    |
| `context`  | For TeX errors, the source line up to where TeX stopped                                                                                              |
| `hint`     | A plain-language explanation of common messages, with `hints: true`                                                                                  |

Duplicates, such as the same error on the console and in the transcript, are
reported once.

## Options

- `resolvePath(path)` maps a path as the log prints it to your own name for it,
  or returns `undefined` for files you don't know, such as installed packages.
  Their messages keep no `path`. Without it, paths are reported as printed.
- `mainFile` is the path for messages whose file the log doesn't show, such as
  when the start of a long log was cut off.
- `lineWidth` is the column TeX wrapped lines at (`max_print_line`). By
  default it is 79, unless the log has longer lines. `false` turns unwrapping
  off.
- `hints` adds `hint` to common messages. `hintFor(message)` returns the same
  hints.

`projectFileResolver(paths, { mainFile })` is a resolver for a project's list of
files. It resolves paths relative to the main file's folder, absolute paths
in a build folder, and paths without the `.tex` extension.

## How it works

TeX's transcript doesn't say which file a message is from. It prints `(` and
the path when it opens a file, and `)` when it closes it. The parser keeps that
stack, and ignores parentheses in places that hold document text: an error's
context lines and a bad box's contents. TeX also wraps lines at 79 columns by
default, which splits paths and messages; LuaTeX wraps some lines at 80. The
parser joins lines of that width before parsing. To avoid wrapping, run TeX
with a larger `max_print_line`, as in `max_print_line=10000 latexmk ...`.

## Tests

The tests read transcripts of hand-made documents in `test/fixtures`, compiled
with every engine, wrapped and unwrapped. `bun run fixtures` regenerates them
with Docker and Texfolia's compiler image. Never add logs of real documents:
they contain the document's text.

```sh
bun test
```

## License

MIT
