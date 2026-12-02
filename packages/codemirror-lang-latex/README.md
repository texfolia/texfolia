# @texfolia/codemirror-lang-latex

LaTeX, BibTeX, and BibTeX style language support for CodeMirror 6: Lezer
parsers (from `@texfolia/latex`) with highlighting, indentation, folding, completions, and a syntax
linter.

**Documentation:** [docs.texfolia.com/developers/packages/codemirror-lang-latex](https://docs.texfolia.com/developers/packages/codemirror-lang-latex/)

## Install

```sh
npm install @texfolia/codemirror-lang-latex @codemirror/language @codemirror/state @codemirror/view @codemirror/autocomplete @codemirror/lint @lezer/common @lezer/highlight @lezer/lr
```

## Usage

```ts
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { languageForFilename, latex } from "@texfolia/codemirror-lang-latex";

const view = new EditorView({
  state: EditorState.create({
    doc: "\\documentclass{article}\n\\begin{document}\nHello $x^2$.\n\\end{document}\n",
    extensions: [latex({ enableAutocomplete: true, enableLinting: true })],
  }),
  parent: document.body,
});

const bibSupport = languageForFilename("references.bib");
```

See the [documentation](https://docs.texfolia.com/developers/packages/codemirror-lang-latex/)
for highlighting, linting, completion, code in `minted` and `lstlisting`, and the
API reference.

## Development

The grammars live in [`@texfolia/latex`](../latex/), the toolchain core.

```sh
bun run build
bun test
```

## License

MIT
