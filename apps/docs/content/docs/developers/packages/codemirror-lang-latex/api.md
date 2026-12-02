---
title: API reference
description: Every export of @texfolia/codemirror-lang-latex.
---

## Language support

### `latex(config?: LatexConfig): LanguageSupport`

LaTeX support: the parser with indentation, folding, comment and bracket
metadata, plus completions and linting as configured.

| `LatexConfig` field  | Type                   | Default | Meaning                                         |
| -------------------- | ---------------------- | ------- | ----------------------------------------------- |
| `enableAutocomplete` | `boolean`              | `true`  | Register `latexCompletionSource`                |
| `enableLinting`      | `boolean`              | `false` | Add `latexLinter(linterOptions)`                |
| `linterOptions`      | `LatexLinterOptions`   |         | Options for the linter                          |
| `codeLanguages`      | `CodeLanguageResolver` |         | Languages for code in `minted` and `lstlisting` |

`CodeLanguageResolver` is either `readonly LanguageDescription[]`, matched by
name, or `(info: string) => Language | Parser | null`.

### `bibtex(): LanguageSupport`

BibTeX (`.bib`) support, with indentation and folding of entries.

### `bst(): LanguageSupport`

BibTeX style (`.bst`) highlighting, using a `StreamLanguage`.

### `languageForFilename(filename: string, config?: LatexConfig): LanguageSupport | null`

The support for a file name's extension: `latex(config)`, `bibtex()`, `bst()`,
or `null`.

### `isLatexFilename(filename: string): boolean`

Whether a file name has a LaTeX-syntax extension.

### `texLanguageDescriptions: readonly LanguageDescription[]`

`LanguageDescription`s for LaTeX, BibTeX, and BibTeX Style.

### `LATEX_EXTENSIONS`, `BIBTEX_EXTENSIONS`, `BST_EXTENSIONS`

The file extensions, without dots, for each language.

## Languages

### `latexLanguage: LRLanguage`

The Lezer language for LaTeX. Its tokenizers and context tracker handle `\verb`,
verbatim environments, math environments, and recovery from unclosed
environments.

### `bibtexLanguage: LRLanguage`

The Lezer language for BibTeX.

### `bstLanguage: StreamLanguage`

The stream language for BibTeX styles.

### `VERBATIM_ENVS: ReadonlySet<string>`, `MATH_ENVS: ReadonlySet<string>`

The environment names the parser reads as verbatim and as math, re-exported
from `@texfolia/latex/syntax`.

## Highlighting

### `latexTags`

Highlight tags for LaTeX and BibTeX: `command`, `environment`, `math`,
`argument`, `option`, `key`, `bibField`, and `verbatim`. The built-in parsers
apply all of them except `key`. See
[Highlighting](/developers/packages/codemirror-lang-latex/highlighting/).

### `latexHighlighting`, `bibtexHighlighting`

The `styleTags` prop sources attached to the LaTeX and BibTeX parsers.

## Linting and completion

### `latexLinter(options?: LatexLinterOptions): (view: EditorView) => Diagnostic[]`

Reports unmatched environments, braces, and math delimiters.

| `LatexLinterOptions` field | Default |
| -------------------------- | ------- |
| `checkEnvironments`        | `true`  |
| `checkBraces`              | `true`  |
| `checkMath`                | `true`  |
| `rules`                    | none    |

`rules` sets levels by code (`unmatched-environment`, `unmatched-brace`,
`unmatched-math`), as in a `texfolia.toml`'s `[lint.rules]`.

### `toCodeMirrorDiagnostic(state: EditorState, diagnostic: Diagnostic): Diagnostic`

Turns a toolchain diagnostic from
[`@texfolia/latex`](/developers/packages/latex/#diagnostics) into a CodeMirror
diagnostic in `state`'s document. Whole-line diagnostics cover their lines'
text, and fixes become actions.

### `latexCompletionSource: CompletionSource`

Completes LaTeX commands, directives, and environment names. See
[Linting and completion](/developers/packages/codemirror-lang-latex/linting-and-completion/).
