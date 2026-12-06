# @texfolia/codemirror-lang-latex

LaTeX, BibTeX, and BibTeX style language support for CodeMirror 6: Lezer
parsers with highlighting, indentation, folding and completions. The parsers
alone, without CodeMirror, are at `@texfolia/codemirror-lang-latex/syntax`.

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
    extensions: [latex({ enableAutocomplete: true })],
  }),
  parent: document.body,
});

const bibSupport = languageForFilename("references.bib");
```

See the [documentation](https://docs.texfolia.com/developers/packages/codemirror-lang-latex/)
for highlighting, completion, linting with `@texfolia/lint`, code in `minted` and `lstlisting`, and the
API reference.

## Development

The grammars are in `src/syntax/*.grammar`; `bun run build` regenerates the
parsers from them.

```sh
bun run build:grammar # Regenerate the Lezer parsers only
bun run build
bun test
```

## License

MIT
