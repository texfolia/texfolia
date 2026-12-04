---
"@texfolia/latex": minor
"@texfolia/codemirror-lang-latex": minor
---

Move the Lezer grammars for LaTeX and BibTeX from `@texfolia/latex/syntax` to `@texfolia/codemirror-lang-latex/syntax`. `@texfolia/latex` now holds only the `texfolia.toml` config and the diagnostics format, and no longer has `@lezer/common` or `@lezer/lr` as peer dependencies. Import `parser`, `bibtexParser`, `MATH_ENVS` and `VERBATIM_ENVS` from `@texfolia/codemirror-lang-latex/syntax` instead.
