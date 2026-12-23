---
title: "@texfolia/lint"
description: A LaTeX linter with fixable rules, configured by texfolia.toml, for everyday use in place of ChkTeX and lacheck.
---

`@texfolia/lint` finds mistakes, typographic slips and outdated LaTeX, and
fixes most of them. It replaces [ChkTeX](https://www.nongnu.org/chktex/) and
lacheck for everyday use: its rules come from theirs and from
[l2tabu](https://ctan.org/pkg/l2tabu), but they run on a LaTeX parser instead of
lines of text, so comments, verbatim, math, URLs, labels and definitions don't
trip them. The parser and rules are Texfolia's Rust core, loaded natively in
Node or as WebAssembly in browsers and Workers.

The same linter runs in the Texfolia editor, in
[`texfolia lint`](/developers/packages/cli/#lint-files), and later in the
language server. All three read the `[lint]` table of
[`texfolia.toml`](/developers/packages/latex/#texfoliatoml) and report the
[shared diagnostics format](/developers/packages/latex/#diagnostics).

## Install

```sh
npm install @texfolia/lint
```

It runs in browsers, Node, Bun and Workers.

## Lint

```ts
import { formatDiagnostic } from "@texfolia/latex";
import { lint } from "@texfolia/lint";

for (const diagnostic of lint(text, { path: "main.tex" }))
  console.log(formatDiagnostic(diagnostic));
// main.tex:4:12: warning[ellipsis]: Use \dots for an ellipsis; three periods are spaced too tightly
```

| Option  | Default | Meaning                                                          |
| ------- | ------- | ---------------------------------------------------------------- |
| `rules` | none    | Levels by rule code, such as `[lint.rules]` from `texfolia.toml` |
| `path`  | none    | Set on each diagnostic                                           |

Diagnostics come back in source order. The three syntax rules
(`unmatched-environment`, `unmatched-brace` and `unmatched-math`) have source
`syntax`; the others have source `lint`.

## Fix

Fixes are safe or unsafe, as in [Ruff](https://docs.astral.sh/ruff/linter/#fix-safety)
and [Biome](https://biomejs.dev/linter/#safe-fixes). A safe fix only corrects
the problem reported. An unsafe fix may change what the document means: `"`
may be a babel shorthand rather than a quotation mark, and `\bf` resets more
of the font than `\bfseries` does. Each `DiagnosticFix` says which it is in
its `safe` field.

```ts
import { fix } from "@texfolia/lint";

const { output, fixed, diagnostics } = fix(text, { unsafe: false });
```

`fix` lints and applies fixes until none apply, at most ten rounds, and returns
the fixed text, how many fixes it applied, and the problems left.
`applyFixes(text, diagnostics, { unsafe })` from `@texfolia/latex` applies
fixes once. `fixEdits` returns the same edits by offset, for editors.

Rules are opinionated, so their fixes do the work: a safe fix exists for most
problems, and `texfolia lint --fix` or the editor's **Fix all** clears them
in one step. `deprecated-font-command` shows how: `{\bf x}` becomes
`\textbf{x}` safely when no other font change is in or around the group, and
only the rare remaining cases need an unsafe fix.

## Rules

Rules have a category, as in oxlint and Biome. **Correctness** problems break
the document. **Suspicious** ones are probably mistakes. **Style** and
**deprecated** ones are typographic conventions and outdated LaTeX.
**Pedantic** rules are often right but noisy, so they start off.

| Code                        | Category    | Default | Fix    | Finds                                                                                                          |
| --------------------------- | ----------- | ------- | ------ | -------------------------------------------------------------------------------------------------------------- |
| `unmatched-environment`     | correctness | error   | none   | `\begin` without a matching `\end`, and the reverse                                                            |
| `unmatched-brace`           | correctness | error   | none   | `{` without a matching `}`, and the reverse                                                                    |
| `unmatched-math`            | correctness | error   | none   | `$`, `$$`, `\(` or `\[` not closed, or closed with the wrong delimiter                                         |
| `command-space`             | suspicious  | warning | safe   | `\LaTeX is`: text macros swallow the space after them. Fix: `\LaTeX{} is`                                      |
| `font-declaration-argument` | suspicious  | warning | unsafe | `\bfseries{x}`, `\em{x}`: declarations reach to the end of the group. Fix: `\textbf{x}`                        |
| `script-braces`             | suspicious  | warning | safe   | `10^10`: only the first digit is raised. Fix: `10^{10}`                                                        |
| `unused-suppression`        | suspicious  | warning | safe   | `% texfolia-ignore` comments that suppress nothing, or name rules that don't exist                             |
| `nonbreaking-space`         | style       | warning | safe   | `figure \ref{a}`, `see \cite{b}`. Fix: `figure~\ref{a}`                                                        |
| `footnote-space`            | style       | warning | safe   | `word \footnote{…}`: the space shows before the mark                                                           |
| `ellipsis`                  | style       | warning | safe   | `...` as three periods. Fix: `\dots`                                                                           |
| `abbreviation-spacing`      | style       | warning | safe   | `e.g. this`: TeX stretches the space like a sentence end. Fix: `e.g.\ this`                                    |
| `space-before-punctuation`  | style       | warning | safe   | `word ,` and `word .`. Other marks are left alone: French typography spaces them                               |
| `space-around-tie`          | style       | warning | safe   | `figure ~\ref`: a space next to `~` makes a double space                                                       |
| `straight-double-quotes`    | style       | warning | unsafe | `"text"`, which prints two closing quotes. Fix: ` ``text'' `                                                   |
| `opening-quote`             | style       | warning | unsafe | `'text'` opened with `'`. Fix: `` `text' ``                                                                    |
| `math-operator`             | style       | warning | safe   | `$sin x$`: operators set in italics as variables. Fix: `$\sin x$`                                              |
| `display-math-dollars`      | deprecated  | warning | safe   | `$$ … $$`, plain TeX display math. Fix: `\[ … \]`                                                              |
| `deprecated-font-command`   | deprecated  | warning | mixed  | `\bf`, `\it`, `\rm`, `\sf`, `\tt`, `\sl`, `\sc`. Fix: `{\bf x}` to `\textbf{x}`, `${\rm x}$` to `$\mathrm{x}$` |
| `eqnarray`                  | deprecated  | warning | none   | The `eqnarray` environment; use `align` from amsmath                                                           |
| `obsolete-package`          | deprecated  | warning | none   | Replaced packages such as `epsfig`, `subfigure`, `a4wide` and `times`                                          |
| `number-range-dash`         | pedantic    | off     | unsafe | `10-20` with a hyphen. Fix: `10--20`                                                                           |

`rules` exports each rule's code, category, default level, fix kind and
description, and `rulesByCode` looks one up.

### What the rules skip

Text rules only look at running prose. They skip comments, `\verb` and
verbatim environments, math, environment names and arguments such as a
`tabular`'s columns, the arguments of commands that take names, keys, paths or
code (`\label`, `\ref`, `\cite`, `\url`, `\href`, `\usepackage`,
`\includegraphics`, `\newcommand` and others), the bodies of `\def`, and
picture code such as `tikzpicture`. Math rules skip text inside math, such as
`\text{…}` and `\operatorname{…}`, and sub- and superscripts that are labels,
like `x_{max}`. `abbreviation-spacing` is off in documents that use
`\frenchspacing`.

## Configure

Set a rule's level in `[lint.rules]`: `"error"`, `"warning"`, `"info"`,
`"hint"`, or `"off"`. Rules not listed keep their default.

```toml
[lint.rules]
nonbreaking-space = "off"
straight-double-quotes = "error"
number-range-dash = "warning"
```

### Read texfolia.toml

`parseConfig(text, path?)` reads a whole `texfolia.toml` with the Rust core's
parser, the one `texfolia` and its language server use, and returns
`{ config, diagnostics }`. In browsers, `await initLint()` first; in Node and
Cloudflare Workers it loads on first use.

```ts
import { lint, parseConfig } from "@texfolia/lint";

const { config, diagnostics } = parseConfig(configText, "texfolia.toml");
const problems = lint(text, { rules: config?.lint?.rules });
```

A file with a mistake gives no `config`, and `config` errors that point at
it. Each code in `[lint.rules]` that no rule has is a `config` warning, code
`unknown-rule`, and the rest of the config still applies, so a config written
for a newer version works with an older one. See
[`texfolia.toml`](/developers/packages/latex/#texfoliatoml) for every key.

## Read the syntax tree

`parseSyntax(text)` returns the tree the linter reads, for tools that need the
structure of a document. The nodes cover the source from start to end without
gaps, so joining `text.slice(from, to)` of the top-level nodes gives back the
text exactly, whatever mistakes it has.

```ts
import { parseSyntax } from "@texfolia/lint";

for (const { kind, name, from, to } of parseSyntax(text))
  console.log(kind, name, text.slice(from, to));
```

`children` holds what is inside a group, an environment, math, or a command's
arguments, and `inner` the range between its delimiters. A delimiter without a
partner is a node of its own, of kind `stray`.

## Suppress problems

A `% texfolia-ignore` comment names the rules it suppresses, separated by
spaces or commas. Without codes it suppresses every rule. Text after a colon
is a reason, for readers.

```latex
Wait... % texfolia-ignore ellipsis: quoting the source exactly

% texfolia-ignore straight-double-quotes
Set \texttt{mode} to "on", as the manual writes it.

% texfolia-ignore-start nonbreaking-space, math-operator
…
% texfolia-ignore-end

% texfolia-ignore-file display-math-dollars
```

| Comment                          | Covers                                            |
| -------------------------------- | ------------------------------------------------- |
| `texfolia-ignore` after code     | Its own line                                      |
| `texfolia-ignore` on its own     | The next line                                     |
| `texfolia-ignore-start` … `-end` | The lines between them, or to the end of the file |
| `texfolia-ignore-file`           | The whole file                                    |

`unused-suppression` reports codes that suppressed nothing, so suppressions
don't outlive the problem; its safe fix removes them. Codes of rules that are
off aren't reported.

## Compared with ChkTeX and lacheck

- It reads a syntax tree, so math inside `\text{}` inside math, `\left[`,
  verbatim and definitions don't confuse it, and rules don't need line-based
  workarounds.
- It leaves out checks that are mostly noise in modern documents: italic
  corrections (ChkTeX 4–6, 28), intersentence spacing after capitals (13),
  spaces around parentheses (36, 37) and `$…$` instead of `\(…\)` (46).
- Most rules have fixes, marked safe or unsafe.
- Rule codes are names, not numbers, in configs and suppressions.
