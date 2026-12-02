---
title: "@texfolia/codemirror-lang-latex"
description: LaTeX, BibTeX, and BibTeX style language support for CodeMirror 6.
---

`@texfolia/codemirror-lang-latex` gives CodeMirror 6 the Lezer parsers for LaTeX
and BibTeX from [`@texfolia/latex`](/developers/packages/latex/), plus a stream parser for BibTeX style files. It provides syntax
highlighting, indentation, folding, completions for commands and environments,
and a syntax linter.

It parses verbatim environments, `\verb`, and math as their own content, so
highlighting and linting don't misread them. Code inside `minted` and
`lstlisting` can be highlighted in its own language.

## Install

```sh
npm install @texfolia/codemirror-lang-latex @codemirror/language @codemirror/state @codemirror/view @codemirror/autocomplete @codemirror/lint @lezer/common @lezer/highlight @lezer/lr
```

The CodeMirror and Lezer packages are peer dependencies, so your editor and this
package share one copy.

## Quick start

```ts
import { EditorState } from "@codemirror/state";
import { latex } from "@texfolia/codemirror-lang-latex";
import { basicSetup, EditorView } from "codemirror";

new EditorView({
  state: EditorState.create({
    doc: "\\documentclass{article}\n\\begin{document}\nHello $x^2$.\n\\end{document}\n",
    extensions: [basicSetup, latex({ enableLinting: true })],
  }),
  parent: document.body,
});
```

The example also uses the `codemirror` package for `basicSetup`. `latex()`
returns a `LanguageSupport`. Completions are on by default; linting is
off unless you pass `enableLinting: true`. Completions show up through
CodeMirror's `autocompletion()` extension, which `basicSetup` includes.

## Pick a language by file name

Projects mix `.tex`, `.bib`, and `.bst` files. `languageForFilename()` returns
the right support for each, or `null` for other files:

```ts
import { languageForFilename } from "@texfolia/codemirror-lang-latex";

const support = languageForFilename("references.bib"); // bibtex()
```

| Extensions                                             | Language                                     | Support    |
| ------------------------------------------------------ | -------------------------------------------- | ---------- |
| `.tex`, `.ltx`                                         | LaTeX documents                              | `latex()`  |
| `.sty`, `.cls`, `.bbx`, `.cbx`, `.lbx`, `.dtx`, `.ins` | LaTeX packages, classes, and BibLaTeX styles | `latex()`  |
| `.bib`                                                 | BibTeX databases                             | `bibtex()` |
| `.bst`                                                 | BibTeX styles                                | `bst()`    |

To use CodeMirror's language-loading machinery instead, add
`texLanguageDescriptions` to your list of `LanguageDescription`s.

## Code in `minted` and `lstlisting`

Pass `codeLanguages` to highlight code blocks in their own language. It takes a
list of `LanguageDescription`s, or a function from the language name in the
document to a `Language` or `Parser`:

```ts
import { languages } from "@codemirror/language-data";
import { latex } from "@texfolia/codemirror-lang-latex";

latex({ codeLanguages: languages });
```

The language name comes from `\begin{minted}{python}`, or from the `language`
option of `\begin{lstlisting}[language=Python]`.

## Next

- [Highlighting](/developers/packages/codemirror-lang-latex/highlighting/): style
  LaTeX with your theme.
- [Linting and completion](/developers/packages/codemirror-lang-latex/linting-and-completion/):
  configure the linter and completion sources.
- [API reference](/developers/packages/codemirror-lang-latex/api/)
