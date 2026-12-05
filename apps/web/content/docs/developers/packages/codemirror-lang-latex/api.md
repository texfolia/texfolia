---
title: API reference
description: Every export of @texfolia/codemirror-lang-latex.
---

## Language support

### `latex(config?: LatexConfig): LanguageSupport`

LaTeX support: the parser with indentation, folding, comment and bracket
metadata, plus completions as configured.

| `LatexConfig` field  | Type                   | Default | Meaning                                         |
| -------------------- | ---------------------- | ------- | ----------------------------------------------- |
| `enableAutocomplete` | `boolean`              | `true`  | Register `latexCompletionSource`                |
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

The environment names the parser reads as verbatim and as math.

## Parsers

`@texfolia/codemirror-lang-latex/syntax` has the bare Lezer parsers, for
reading LaTeX without CodeMirror. It needs only `@lezer/common` and
`@lezer/lr`.

```ts
import { parser } from "@texfolia/codemirror-lang-latex/syntax";

const tree = parser.parse(String.raw`\begin{document}Hello $x$\end{document}`);
console.log(tree.toString());
// Document(Environment(BeginEnv(BeginCommand,"{",EnvName(Text),"}"),Text,InlineMath(SingleDollar,Text,SingleDollar),EndEnv(EndCommand,"{",EnvName(Text),"}")))
```

`parser` and `bibtexParser` are Lezer `LRParser`s with no highlighting or
editor props. Add your own with `parser.configure({ props })`. The node names
are listed in the
[grammar](https://github.com/texfolia/texfolia/blob/main/packages/codemirror-lang-latex/src/syntax/latex.grammar).
It also exports `VERBATIM_ENVS` and `MATH_ENVS`.

## Highlighting

### `latexTags`

Highlight tags for LaTeX and BibTeX: `command`, `environment`, `math`,
`argument`, `option`, `key`, `bibField`, and `verbatim`. The built-in parsers
apply all of them except `key`. See
[Highlighting](/docs/developers/packages/codemirror-lang-latex/highlighting).

### `latexHighlighting`, `bibtexHighlighting`

The `styleTags` prop sources attached to the LaTeX and BibTeX parsers.

## Linting and completion

### `toCodeMirrorDiagnostic(state: EditorState, diagnostic: Diagnostic): Diagnostic`

Turns a toolchain diagnostic from
[`@texfolia/latex`](/docs/developers/packages/latex#diagnostics) into a CodeMirror
diagnostic in `state`'s document. Whole-line diagnostics cover their lines'
text, and fixes become actions.

### `latexCompletionSource: CompletionSource`

Completes LaTeX commands, directives, and environment names. See
[Linting and completion](/docs/developers/packages/codemirror-lang-latex/linting-and-completion).
