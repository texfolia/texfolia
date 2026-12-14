---
title: texfolia
description: The texfolia command, which formats and lints LaTeX files from a terminal or CI.
---

The `texfolia` package is the `texfolia` command. `texfolia fmt` formats LaTeX,
and `texfolia lint` finds and fixes problems with
[`@texfolia/lint`](/developers/packages/lint/). Both read
[`texfolia.toml`](/developers/packages/latex/#texfoliatoml), so files come out
the same in a terminal, in CI, and in the Texfolia editor.

It's a native program, installed through npm as a package for your platform,
so there's nothing to compile and no Rust toolchain to install. The formatter is
the one [`@texfolia/fmt`](/developers/packages/fmt/) and the Texfolia editor
run as WebAssembly, so a file formats the same everywhere.

## Install

```sh
npm install --save-dev texfolia@alpha
npx texfolia fmt
```

The npm package also includes `texfolia compile`. Set up a compile key and
build from your editor or CI. [Cloud compilation guide](/cloud-compilation/)

## Format files

```sh
texfolia fmt                  # every LaTeX file under the current directory
texfolia fmt main.tex chapters
texfolia fmt --check          # in CI: list files that need formatting
cat main.tex | texfolia fmt --stdin > formatted.tex
```

In a directory, `texfolia fmt` formats `.tex`, `.bib`, `.sty` and `.cls` files,
and skips hidden files and folders and
`node_modules`. A file named on the command line is formatted whatever its
extension.

| Option            | Meaning                                                       |
| ----------------- | ------------------------------------------------------------- |
| `--check`         | Don't write files; list the ones that would change            |
| `--stdin`         | Format standard input and write the result to standard output |
| `--config <path>` | Use this config file instead of the nearest `texfolia.toml`   |
| `-q`, `--quiet`   | Don't show the formatter's warnings                           |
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

The keys and defaults are [tex-fmt](https://github.com/WGUNDERWOOD/tex-fmt)'s.
See [`[fmt]`](/developers/packages/latex/#fmt) for each one, and
[What formatting changes](/developers/packages/fmt/#what-formatting-changes)
for what the formatter does with them. `texfolia fmt` doesn't read
`tex-fmt.toml`: move its formatting keys under `[fmt]` unchanged.

If a config isn't valid, `texfolia fmt` prints where the mistake is and exits
with status 2 before it formats anything, rather than format with part of the
config:

```text
texfolia.toml:2:1: error[invalid-value]: fmt.tabsize: Invalid value: Expected <=255 but received 300
```

## Warnings

The formatter warns about what it can't format well, such as an `\end` without
its `\begin` or a line too long to wrap. `texfolia fmt` prints each warning to standard error in the
[diagnostics format](/developers/packages/latex/#diagnostics) every Texfolia
tool uses, with source `fmt`, and still formats the file:

```text
main.tex:12: warning[fmt]: Indentation goes below zero: more environments or brackets close than open.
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

## Start a project

`texfolia init` writes a basic `main.tex` and a `texfolia.toml` into a folder,
so you can start a LaTeX project locally and open it in VS Code or any other
editor. It needs no Texfolia account or network connection.

```sh
texfolia init paper  # into ./paper, creating it if needed
texfolia init        # into the current directory
```

The `texfolia.toml` names `main.tex` as the main file and compiles it with
`pdflatex`. `texfolia init` also adds a `.gitignore` for LaTeX's build output
and a `.vscode/extensions.json` that recommends the Texfolia extension, unless
the folder already has them. `texfolia fmt` and `texfolia lint` read the new
`texfolia.toml` straight away.

`texfolia init` never overwrites anything. If `main.tex` or `texfolia.toml`
already exists in the folder, it lists them and writes nothing. Other files in
the folder are left alone.

| Option         | Meaning   |
| -------------- | --------- |
| `-h`, `--help` | Show help |

It exits with status 0 when the project is written and 2 otherwise.

## Language server

`texfolia lsp` runs a Language Server Protocol (LSP) server over stdio for
formatting, incremental lint diagnostics, quick fixes, fix-all on save, and live
`texfolia.toml` reload. See [Language server & editors](/developers/lsp/) for
VS Code, Neovim, Helix, and generic LSP client setup.

## Use from JavaScript

The package only installs the command. To format or lint strings from
JavaScript, use [`@texfolia/fmt`](/developers/packages/fmt/) or
[`@texfolia/lint`](/developers/packages/lint/) directly.
