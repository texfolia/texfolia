---
title: "@texfolia/cli"
description: The texfolia command, which formats LaTeX files with tex-fmt from a terminal or CI.
---

`@texfolia/cli` is the `texfolia` command. `texfolia fmt` formats LaTeX with
[tex-fmt](https://github.com/WGUNDERWOOD/tex-fmt), configured by the `[fmt]`
table of [`texfolia.toml`](/developers/packages/latex/#texfoliatoml), so files
come out the same in a terminal, in CI, and in the Texfolia editor.

It runs upstream tex-fmt, unmodified, as WebAssembly through
[`@texfolia/tex-fmt`](/developers/packages/tex-fmt/), so it needs only Node 20
or later, or Bun. There's nothing to compile and no Rust toolchain to install.

## Install

```sh
npm install --save-dev @texfolia/cli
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

## Use from JavaScript

The package also exports `run(args, io?)`, which runs the command in-process
and returns its exit status, and `fmtDiagnostics(logs, path?)`, which turns
tex-fmt's `logs` into diagnostics. To format strings, use
[`@texfolia/tex-fmt`](/developers/packages/tex-fmt/) directly.
