# @texfolia/latex-analysis

Private. Checks a LaTeX project's files against each other and keeps what the
editor shows about the whole project: labels, citations, package commands,
problems, the outline and word counts.

- `.`: `scanFile` and `analyzeProject` (problems as `@texfolia/latex`
  diagnostics with `source: "project"`), `LatexAnalyzer` (keeps one worker up
  to date), `projectOutline`, and BibTeX key helpers.
- `./worker`: `createProjectAnalysisWorker`, the worker's state and answers
  without the worker. The app's worker entry wires it to `self`.
- `./completion`: `latexCompletion`, a CodeMirror completion source for
  labels, citations, package commands and file paths.

See [docs/architecture/web-packages.md](../../docs/architecture/web-packages.md).
