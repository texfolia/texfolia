# @texfolia/editor

Project-aware LaTeX editing for CodeMirror 6: diagnostics and completions across
files, formatting commands, symbols, tables pasted from spreadsheets, outline,
math ranges, and BibTeX helpers. Works with vanilla CodeMirror,
`@uiw/react-codemirror`, or any other wrapper.

**Documentation:** [docs.texfolia.com/developers/packages/editor](https://docs.texfolia.com/developers/packages/editor/)

## Install

```sh
npm install @texfolia/editor @codemirror/autocomplete @codemirror/language @codemirror/lint @codemirror/state @codemirror/view @lezer/highlight
```

## Usage

```ts
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  editorLanguage,
  emptyAnalysis,
  latexCompletion,
  toggleLatexCommand,
} from "@texfolia/editor";

const view = new EditorView({
  state: EditorState.create({
    doc: "\\documentclass{article}\n\\begin{document}\nHello world\n\\end{document}\n",
    extensions: [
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

toggleLatexCommand("textbf")(view);
```

See the [documentation](https://docs.texfolia.com/developers/packages/editor/)
for project analysis in a Web Worker, commands and helpers, and the API
reference.

## Development

```sh
bun run build
bun test
```

## License

MIT
