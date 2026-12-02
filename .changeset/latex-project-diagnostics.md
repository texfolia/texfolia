---
"@texfolia/latex": minor
---

Diagnostics can have `source: "project"`, for checks across a project's files such as undefined labels and citations, and an optional `data` record of facts that actions on the problem need, like LSP's `Diagnostic.data`. Adds the `FileDiagnostic` type, a diagnostic with a `path`.
