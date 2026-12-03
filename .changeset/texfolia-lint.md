---
"@texfolia/lint": minor
"texfolia": minor
"@texfolia/latex": minor
"@texfolia/codemirror-lang-latex": patch
---

Add `@texfolia/lint`, a LaTeX linter with 21 rules from ChkTeX, lacheck and l2tabu, safe and unsafe fixes, `[lint.rules]` levels from `texfolia.toml`, and `% texfolia-ignore` suppressions. The `texfolia` package adds `texfolia lint [--fix] [--unsafe-fixes]`. In the editor, **Fix all** applies every safe fix in a file. `@texfolia/latex` adds a `safe` flag to diagnostic fixes, `applyFixes` and `fixEdits`, parses brackets in math as delimiters so `\left[ … \right]` no longer swallows what follows, and lets `checkSyntax` accept math inside text inside math, as in `\(\text{3$\times$3}\)`. `@texfolia/codemirror-lang-latex` labels unsafe fixes in `toCodeMirrorDiagnostic`.
