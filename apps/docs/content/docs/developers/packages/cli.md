---
title: texfolia
description: The texfolia command, which formats and lints LaTeX files from a terminal or CI.
---

The `texfolia` package is the `texfolia` command. `texfolia fmt` formats LaTeX with
[tex-fmt](https://github.com/WGUNDERWOOD/tex-fmt), and `texfolia lint` finds
and fixes problems with [`@texfolia/lint`](/developers/packages/lint/). Both
read [`texfolia.toml`](/developers/packages/latex/#texfoliatoml), so files come
out the same in a terminal, in CI, and in the Texfolia editor.

It runs upstream tex-fmt, unmodified, as WebAssembly through
[`@texfolia/fmt`](/developers/packages/fmt/), so it needs only Node 20
or later, or Bun. There's nothing to compile and no Rust toolchain to install.

## Install

```sh
npm install --save-dev texfolia@alpha
npx texfolia fmt
```

## Format files

```sh
texfolia fmt                  # every LaTeX file under the current directory
texfolia fmt main.tex chapters
texfolia fmt --check          # in CI: list files that need formatting
cat main.tex | texfolia fmt --stdin > formatted.tex
```

In a directory, `texfolia fmt` formats `.tex`, `.bib`, `.sty` and `.cls` files,
the extensions tex-fmt looks for, and skips hidden files and folders and
`node_modules`. A file named on the command line is formatted whatever its
extension.

| Option            | Meaning                                                       |
| ----------------- | ------------------------------------------------------------- |
| `--check`         | Don't write files; list the ones that would change            |
| `--stdin`         | Format standard input and write the result to standard output |
| `--config <path>` | Use this config file instead of the nearest `texfolia.toml`   |
| `-q`, `--quiet`   | Don't show tex-fmt's warnings                                 |
| `-h`, `--help`    | Show help                                                     |

| Exit status | Meaning                                                                |
| ----------- | ---------------------------------------------------------------------- |
| `0`         | Done. With `--check`, every file is already formatted                  |
| `1`         | `--check` found files that would change                                |
| `2`         | A config isn't valid, a path doesn't exist, or a file couldn't be read |

## Configure

Each file uses the nearest `texfolia.toml` in its folder or a parent folder.
`--stdin` uses the one for the current directory.

```toml
[fmt]
wraplen = 100
tabsize = 4
format-tables = true
```

The keys and defaults are tex-fmt's. See
[`[fmt]`](/developers/packages/latex/#fmt) for each one. `texfolia fmt` doesn't
read `tex-fmt.toml`: move its formatting keys under `[fmt]` unchanged.

If a config isn't valid, `texfolia fmt` prints where the mistake is and exits
with status 2 before it formats anything, rather than format with part of the
config:

```text
texfolia.toml:2:1: error[invalid-value]: fmt.tabsize: Invalid value: Expected <=255 but received 300
```

## Warnings

tex-fmt warns about structure it can't indent, such as an `\end` without its
`\begin`. `texfolia fmt` prints each warning to standard error in the
[diagnostics format](/developers/packages/latex/#diagnostics) every Texfolia
tool uses, with source `fmt`, and still formats the file:

```text
main.tex:12: warning[tex-fmt]: Line 12 (1). Indent is negative. \end{figure}
```

## Lint files

`texfolia lint` checks LaTeX with [`@texfolia/lint`](/developers/packages/lint/)
and fixes what it can:

```sh
texfolia lint                  # every .tex and .ltx file under the current directory
texfolia lint main.tex chapters
texfolia lint --fix            # apply safe fixes
texfolia lint --unsafe-fixes   # apply unsafe fixes too
texfolia lint --format json    # diagnostics as a JSON array, for other tools
```

It prints one line per problem in the
[diagnostics format](/developers/packages/latex/#diagnostics), then a summary:

```text
main.tex:4:12: warning[ellipsis]: Use \dots for an ellipsis; three periods are spaced too tightly
main.tex:9:1: error[unmatched-environment]: Unclosed environment “itemize”
Found 2 problems (1 error, 1 warning) in 3 files.
1 fixable with --fix.
```

In a directory it checks `.tex` and `.ltx` files, skipping hidden files and
folders and `node_modules`; package and class files are left out. A file named
on the command line is checked whatever its extension. Each file uses the
`[lint]` table of the nearest `texfolia.toml`, and codes in `[lint.rules]` that
no rule has are warned about on standard error.

| Option                | Meaning                                                                                                        |
| --------------------- | -------------------------------------------------------------------------------------------------------------- |
| `--fix`               | Apply safe fixes and write the files                                                                           |
| `--unsafe-fixes`      | Apply unsafe fixes too, which may change what the document means. Implies `--fix`                              |
| `--stdin`             | Check standard input. With `--fix`, write the fixed text to standard output and the problems to standard error |
| `--config <path>`     | Use this config file instead of the nearest `texfolia.toml`                                                    |
| `--format <format>`   | `text` (the default) or `json`, an array of diagnostics with their fixes                                       |
| `--error-on-warnings` | Exit with status 1 for warnings too                                                                            |
| `-h`, `--help`        | Show help                                                                                                      |

| Exit status | Meaning                                                                  |
| ----------- | ------------------------------------------------------------------------ |
| `0`         | No problems at error level are left                                      |
| `1`         | Problems at error level are left, or warnings with `--error-on-warnings` |
| `2`         | A config isn't valid, a path doesn't exist, or a file couldn't be read   |

## Language server

`texfolia lsp` runs a Language Server Protocol (LSP) server over stdio for
formatting, incremental lint diagnostics, quick fixes, fix-all on save, and live
`texfolia.toml` reload. See [Language server & editors](/developers/lsp/) for
VS Code, Neovim, Helix, and generic LSP client setup.

## Use from JavaScript

The package also exports `run(args, io?)`, which runs the command in-process
and returns its exit status, `lint(io, paths, options?)` and `fmt(io, paths, options?)`, which run one command with a `CliIO`, and `fmtDiagnostics(logs, path?)`, which turns
tex-fmt's `logs` into diagnostics. To format or lint strings, use
[`@texfolia/fmt`](/developers/packages/fmt/) or
[`@texfolia/lint`](/developers/packages/lint/) directly.
