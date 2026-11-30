---
title: "@texfolia/editor"
description: Project-aware LaTeX editing for CodeMirror 6.
---

`@texfolia/editor` is the LaTeX tooling behind Texfolia's editor, as plain
CodeMirror 6 extensions and functions. It works with vanilla CodeMirror,
`@uiw/react-codemirror`, or any other wrapper.

It covers:

- **Project analysis**: labels, citations, includes, and packages across every
  file, with diagnostics for undefined labels, unknown citations, missing files,
  and more
- **Completions** for labels, citation keys, file paths, and package commands
- **Editing commands**: bold, italic, underline, headings, symbols, packages,
  and tables pasted from spreadsheets
- **Outline** of a project's sections, following `\input` and `\include`
- **Math ranges** for live previews, and the document's macros
- **BibTeX helpers** for keys and DOIs, arXiv IDs, and ISBNs
- **Format diffs** that apply a formatter's output as small edits

Language support comes from
[`@texfolia/codemirror-lang-latex`](/developers/packages/codemirror-lang-latex/),
and word counts from [`@texfolia/latex-prose`](/developers/packages/latex-prose/).

## Install

```sh
npm install @texfolia/editor @codemirror/autocomplete @codemirror/language @codemirror/lint @codemirror/state @codemirror/view @lezer/highlight
```

## Quick start

`editorLanguage()` gives a file its language support, syntax checks, and
project diagnostics:

```ts
import { EditorState } from "@codemirror/state";
import {
  editorLanguage,
  emptyAnalysis,
  latexCompletion,
  toggleLatexCommand,
} from "@texfolia/editor";
import { basicSetup, EditorView } from "codemirror";

const view = new EditorView({
  state: EditorState.create({
    doc: "\\documentclass{article}\n\\begin{document}\nHello world\n\\end{document}\n",
    extensions: [
      basicSetup,
      editorLanguage({
        filename: "main.tex",
        completion: latexCompletion(() => emptyAnalysis, ["main.tex"]),
        getProblems: () => [],
        publishSyntax: () => {},
      }),
    ],
  }),
  parent: document.body,
});

// Commands are CodeMirror StateCommands.
toggleLatexCommand("textbf")(view);
```

With `emptyAnalysis`, completions and diagnostics know only the open file. To
make them project-aware, see
[Project analysis](/developers/packages/editor/project-analysis/).

## Next

- [Project analysis](/developers/packages/editor/project-analysis/): diagnostics
  and completions across files
- [Commands and helpers](/developers/packages/editor/commands/): formatting,
  symbols, tables, outline, math, and BibTeX
- [API reference](/developers/packages/editor/api/)
