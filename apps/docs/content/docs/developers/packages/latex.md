---
title: "@texfolia/latex"
description: The shared parser, config file, and diagnostics format of the Texfolia LaTeX toolchain.
---

`@texfolia/latex` is the core the other Texfolia tools build on. It has three
parts:

- **A parser.** Lezer grammars for LaTeX and BibTeX, in
  `@texfolia/latex/syntax`. `@texfolia/codemirror-lang-latex` uses the same
  parser for highlighting, folding and completion, and the linter walks the
  same tree.
- **A config file.** `texfolia.toml`, which the formatter, the linter and later
  tools read from a project's root.
- **A diagnostics format.** Every tool reports problems as the same
  `Diagnostic` objects, so the editor, the command line and the language server
  show them the same way.

## Install

```sh
npm install @texfolia/latex @lezer/common @lezer/lr
```

`@lezer/common` and `@lezer/lr` are peer dependencies of
`@texfolia/latex/syntax` only. `@texfolia/latex` itself depends on `valibot`
and `smol-toml`.

## Parse LaTeX

```ts
import { parser } from "@texfolia/latex/syntax";

const tree = parser.parse(String.raw`\begin{document}Hello $x$\end{document}`);
console.log(tree.toString());
// Document(Environment(BeginEnv(BeginCommand,"{",EnvName(Text),"}"),Text,InlineMath(SingleDollar,Text,SingleDollar),EndEnv(EndCommand,"{",EnvName(Text),"}")))
```

`parser` and `bibtexParser` are Lezer `LRParser`s with no highlighting or
editor props. Add your own with `parser.configure({ props })`. The node names
are listed in the
[grammar](https://github.com/texfolia/texfolia/blob/main/packages/latex/src/syntax/latex.grammar).

## Check syntax

`checkSyntax(text, options?)` finds unbalanced structure and returns
diagnostics:

| Code                    | Finds                                                     |
| ----------------------- | --------------------------------------------------------- |
| `unmatched-environment` | `\begin{…}` without a matching `\end{…}`, and the reverse |
| `unmatched-brace`       | Unmatched `{` and `}`                                     |
| `unmatched-math`        | Unclosed or mismatched `$`, `$$`, `\(` and `\[`           |

It skips comments, escaped characters, `\verb` and verbatim environments.
Math can open again inside a group in math, as in `\(\text{3$\times$3}\)`.
These are the first rules of [`@texfolia/lint`](/developers/packages/lint/),
which runs them with the rest.

| Option  | Default | Meaning                                                                            |
| ------- | ------- | ---------------------------------------------------------------------------------- |
| `tree`  | parsed  | A tree of `text` from `parser`, such as the editor's                               |
| `path`  | none    | Set on each diagnostic                                                             |
| `rules` | errors  | Levels by code, such as `[lint.rules]` from `texfolia.toml`; `"off"` skips a check |

## Diagnostics

A `Diagnostic` is a plain object, so it can be sent as JSON:

| Field       | Type                                                                           | Meaning                                              |
| ----------- | ------------------------------------------------------------------------------ | ---------------------------------------------------- |
| `source`    | `"syntax"`, `"lint"`, `"fmt"`, `"prose"`, `"config"`, `"compile"`, `"project"` | The tool that reported it                            |
| `code`      | string                                                                         | A stable id, such as a rule name: `unmatched-brace`  |
| `severity`  | `"error"`, `"warning"`, `"info"`, `"hint"`                                     | How serious it is                                    |
| `message`   | string                                                                         | One sentence                                         |
| `path`      | string, optional                                                               | The file, relative to the project root               |
| `line`      | integer ≥ 1                                                                    | Where it starts                                      |
| `column`    | integer ≥ 1, optional                                                          | Where it starts on `line`; without it, whole lines   |
| `endLine`   | integer ≥ 1, optional                                                          | Where it ends; defaults to `line`                    |
| `endColumn` | integer ≥ 1, optional                                                          | Where it ends, exclusive                             |
| `fixes`     | `DiagnosticFix[]`, optional                                                    | Changes that resolve it, best first                  |
| `data`      | object of JSON values, optional                                                | Facts that actions on it need, defined by its `code` |

Lines and columns are 1-based, and columns count UTF-16 code units, like
JavaScript strings, CodeMirror and the Language Server Protocol. A diagnostic
without `column` covers whole lines: the Texfolia compiler, which reads TeX's
log, only knows lines. `project` diagnostics come from checks across a
project's files, such as an undefined label or citation. `FileDiagnostic` is a
`Diagnostic` whose `path` is set.

A `DiagnosticFix` has a `title`, `edits`, and `safe`: `true` when the fix only
corrects the problem and keeps what the author meant. Fixes without it are
unsafe, and tools apply them only when asked, as `texfolia lint --unsafe-fixes`
does. Each `TextEdit` has `line`, `column`, `endLine`, `endColumn` and the
replacement `text`.

`applyFixes(text, diagnostics, { unsafe })` applies the first fix of each
diagnostic that is safe, or any fix with `unsafe: true`, and skips fixes whose
edits overlap one already applied. It returns the new text and how many fixes
it applied. `fixEdits` takes the same arguments and returns the chosen edits
by offset, sorted, for editors that apply changes themselves.

The schemas are exported for validation, such as `diagnosticSchema` for
[Valibot](https://valibot.dev/), and as JSON Schema in
`@texfolia/latex/schemas/diagnostic.schema.json`.

### Convert positions

Tools that work with string offsets convert with a `LineIndex`:

```ts
import { LineIndex, offsetsOf, rangeOf } from "@texfolia/latex";

const index = new LineIndex(text);
const range = rangeOf(index, from, to); // { line, column, endLine, endColumn }
const { from, to } = offsetsOf(index, diagnostic);
```

### Show diagnostics

| Function                                    | Output                                                          |
| ------------------------------------------- | --------------------------------------------------------------- |
| `formatDiagnostic(diagnostic)`              | One command-line line: `main.tex:3:5: error[code]: message`     |
| `toLspDiagnostic(diagnostic, index?)`       | A Language Server Protocol `Diagnostic`, 0-based                |
| `toCodeMirrorDiagnostic(state, diagnostic)` | A CodeMirror diagnostic, from `@texfolia/codemirror-lang-latex` |

## texfolia.toml

A project's toolchain config lives in `texfolia.toml` at its root. Every table
and key is optional.

```toml
#:schema ./node_modules/@texfolia/latex/schemas/texfolia.schema.json

[compile]
main = "thesis.tex"
engine = "lualatex"

[fmt]
wraplen = 100
tabsize = 4
format-tables = true

[lint.rules]
unmatched-math = "warning"

[spelling]
language = "en-GB"
```

Editors that read JSON Schema for TOML, such as Taplo and the Even Better TOML
extension for VS Code, complete and check keys with the `#:schema` line. The
schema will also be hosted at a stable URL.

### [compile]

What the Texfolia editor compiles, and how.

| Key      | Default      | Meaning                                                                                                                                         |
| -------- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `main`   | `"main.tex"` | The document to compile, a `.tex` path relative to `texfolia.toml`. Without it, `main.tex`, else the first `.tex` file, outermost folders first |
| `engine` | `"pdflatex"` | `"pdflatex"`, `"xelatex"` or `"lualatex"`, each run through latexmk                                                                             |

### [fmt]

How LaTeX is formatted. The keys and defaults are upstream
[tex-fmt](https://github.com/WGUNDERWOOD/tex-fmt)'s, so the contents of a
`tex-fmt.toml` copy over unchanged. Its `verbosity`, `check`, `print`,
`fail-on-change` and `stdin` keys are command-line choices and aren't read
here.

| Key              | Default        | Meaning                                                     |
| ---------------- | -------------- | ----------------------------------------------------------- |
| `wrap`           | `true`         | Wrap long lines                                             |
| `wraplen`        | `80`           | Line length for wrapping                                    |
| `wrapmin`        | `wraplen - 10` | Target minimum length of wrapped lines (`wraplen` under 50) |
| `tabsize`        | `2`            | Indentation characters per level, 0 to 255                  |
| `tabchar`        | `"space"`      | `"space"` or `"tab"`                                        |
| `format-tables`  | `false`        | Align the columns of tables                                 |
| `lists`          | `[]`           | More environments formatted like `itemize`                  |
| `verbatims`      | `[]`           | More environments left exactly as written                   |
| `no-indent-envs` | `[]`           | More environments whose bodies aren't indented              |
| `wrap-chars`     | `[" "]`        | Single characters lines may wrap after                      |

`texfolia.toml` replaces `tex-fmt.toml`: Texfolia's tools don't read
`tex-fmt.toml`. To move a project over, put its formatting keys under `[fmt]`.
[`texfolia fmt`](/developers/packages/cli/) formats files with these keys, and
and so does **Format document** in the Texfolia editor.

### [lint]

`rules` sets the level of each rule by its code: `"error"`, `"warning"`,
`"info"`, `"hint"`, or `"off"`. Rules not listed keep their default level.
Codes are lowercase-kebab-case. The rules and their codes are listed in
[`@texfolia/lint`](/developers/packages/lint/#rules).

### [spelling]

How the Texfolia editor checks prose.

| Key        | Default   | Meaning                                                      |
| ---------- | --------- | ------------------------------------------------------------ |
| `language` | `"en-US"` | `"en-US"`, `"en-GB"`, `"en-CA"`, or `"off"` to stop checking |
| `grammar`  | `true`    | Check grammar as well as spelling                            |

### Read the config

```ts
import { parseConfig } from "@texfolia/latex";

const { config, diagnostics } = parseConfig(text, "texfolia.toml");
```

`config` is `undefined` when the file isn't valid TOML or doesn't match the
schema. `diagnostics` then has `config` diagnostics (`invalid-toml`,
`unknown-key` or `invalid-value`) pointing at the problem, and tools should
report them instead of running with part of the config.

The JSON Schema is `@texfolia/latex/schemas/texfolia.schema.json`, and
`configSchema` is its Valibot schema.

### Change one key

`editConfig` changes one key and keeps everything else as written: comments,
blank lines, key order and other tables. It returns a single edit, or
`undefined` when the file already says so. A value of `undefined` removes the
key, and its table once nothing else is in it.

```ts
import { applyConfigEdit, editConfig } from "@texfolia/latex";

const edit = editConfig(text, ["compile", "engine"], "xelatex");
const next = applyConfigEdit(text, edit);
```

It throws `ConfigEditError` when the file isn't valid TOML, or when the key's
table is written inline, as in `lint = { rules = { … } }` or `fmt.wrap = true`,
which a one-line edit can't reach. The Texfolia editor's Settings uses it to
write `texfolia.toml`.
