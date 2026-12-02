---
title: Linting and completion
description: Check LaTeX structure and complete commands and environments.
---

## Linting

`latex({ enableLinting: true })` adds a linter that walks the syntax tree and
reports:

- `\begin{…}` without a matching `\end{…}`, and the reverse
- Unmatched `{` and `}`
- Unclosed `$`, `$$`, `\(`, and `\[`

It skips comments, escaped characters, `\verb`, and verbatim environments. It
checks structure only; it doesn't know which commands exist.

Turn checks off with `linterOptions`:

```ts
latex({
  enableLinting: true,
  linterOptions: { checkBraces: false },
});
```

| Option              | Default | Checks                       |
| ------------------- | ------- | ---------------------------- |
| `checkEnvironments` | `true`  | Matching `\begin` and `\end` |
| `checkBraces`       | `true`  | Matching braces              |
| `checkMath`         | `true`  | Closed math delimiters       |

`linterOptions.rules` takes levels by code, such as `[lint.rules]` from a
project's [`texfolia.toml`](/developers/packages/latex/#texfoliatoml):
`{ "unmatched-math": "warning" }`. The codes are `unmatched-environment`,
`unmatched-brace` and `unmatched-math`.

To run the linter yourself, for example to combine it with other diagnostics,
call `latexLinter(options)`. It returns a function from an `EditorView` to
CodeMirror `Diagnostic`s, which you can pass to `linter()` from
`@codemirror/lint`.

The checks themselves are `checkSyntax` from
[`@texfolia/latex/syntax`](/developers/packages/latex/#check-syntax), which
works without CodeMirror and reports the toolchain's shared diagnostics.
`toCodeMirrorDiagnostic(state, diagnostic)` turns any of those diagnostics,
such as a linter's or a compiler's, into a CodeMirror diagnostic with its fixes
as actions.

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
