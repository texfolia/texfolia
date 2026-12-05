---
title: Linting and completion
description: Show @texfolia/lint diagnostics and complete commands and environments.
---

## Linting

This package doesn't lint by itself. To show diagnostics, run
[`@texfolia/lint`](/docs/developers/packages/lint) in a CodeMirror `linter()` and
convert its diagnostics with `toCodeMirrorDiagnostic`:

```ts
import { linter } from "@codemirror/lint";
import { latex, toCodeMirrorDiagnostic } from "@texfolia/codemirror-lang-latex";
import { initLint, lint } from "@texfolia/lint";

await initLint();

const extensions = [
  latex(),
  linter((view) =>
    lint(view.state.doc.toString()).map((diagnostic) =>
      toCodeMirrorDiagnostic(view.state, diagnostic),
    ),
  ),
];
```

That reports unmatched environments, braces and math delimiters, plus every
other rule of `@texfolia/lint`. Pass `rules`, such as `[lint.rules]` from a
project's [`texfolia.toml`](/docs/developers/packages/latex#texfoliatoml), to set
their levels.

`toCodeMirrorDiagnostic(state, diagnostic)` turns any toolchain diagnostic,
such as a linter's or a compiler's, into a CodeMirror diagnostic. Its fixes
become actions, and unsafe ones are labelled so.

## Completion

With `enableAutocomplete` (the default), `latex()` registers
`latexCompletionSource` as the language's completion source. It completes:

- Common LaTeX commands, after a backslash and at least one letter
- Package, class, and BibLaTeX directives
- Environment names in `\begin{…}` and `\end{…}`. Choosing one after `\begin`
  also inserts the matching `\end`.

It never completes inside comments.

To combine it with your own sources, turn the built-in one off and pass them all
to `autocompletion()`:

```ts
import { autocompletion } from "@codemirror/autocomplete";
import { latex, latexCompletionSource } from "@texfolia/codemirror-lang-latex";

const extensions = [
  latex({ enableAutocomplete: false }),
  autocompletion({ override: [latexCompletionSource, myCitationSource] }),
];
```

The package only sees one file. For completions that know a project's labels,
citations, files, and packages, add your own completion source next to
`latexCompletionSource`, as `myCitationSource` does above.
