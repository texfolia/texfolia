# @texfolia/latex

## 0.1.0-alpha.0

### Minor Changes

- 3c69c54: Diagnostics can have `source: "project"`, for checks across a project's files such as undefined labels and citations, and an optional `data` record of facts that actions on the problem need, like LSP's `Diagnostic.data`. Adds the `FileDiagnostic` type, a diagnostic with a `path`.
- dd71e8e: Add `@texfolia/lint`, a LaTeX linter with 21 rules from ChkTeX, lacheck and l2tabu, safe and unsafe fixes, `[lint.rules]` levels from `texfolia.toml`, and `% texfolia-ignore` suppressions. The `texfolia` package adds `texfolia lint [--fix] [--unsafe-fixes]`. In the editor, **Fix all** applies every safe fix in a file. `@texfolia/latex` adds a `safe` flag to diagnostic fixes, `applyFixes` and `fixEdits`, parses brackets in math as delimiters so `\left[ … \right]` no longer swallows what follows, and lets `checkSyntax` accept math inside text inside math, as in `\(\text{3$\times$3}\)`. `@texfolia/codemirror-lang-latex` labels unsafe fixes in `toCodeMirrorDiagnostic`.
