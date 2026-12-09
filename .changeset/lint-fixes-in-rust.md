---
"@texfolia/lint": minor
---

Fixes run in the Rust core, as they do in the `texfolia` command and its language server. `fix()` calls it, and lint sessions gain `fixEdits(options)`, the edits for an editor's "Fix all" in UTF-16 offsets. `offsetFixEdits()` and the `ApplyFixesOptions` type re-export are removed: use `session.fixEdits()`, or `applyFixes` from `@texfolia/latex`. `fix()` now returns the remaining diagnostics in source order.
