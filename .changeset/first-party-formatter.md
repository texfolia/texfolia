---
"@texfolia/fmt": minor
"texfolia": minor
---

Format LaTeX with Texfolia's own formatter instead of tex-fmt. It reads the same `[fmt]` settings and matches tex-fmt's output on most documents, but never changes what a document prints: it doesn't split lines where that adds a space, keeps a comment after `\\%` a comment, and formats idempotently. It is faster than tex-fmt for every file size, and the WebAssembly module is 27 KB instead of 367 KB (Brotli). `@texfolia/fmt` adds `formatEdits`, which returns only the ranges that change; its warnings in `logs` are now `Line N: message`, the module is `fmt_bg.wasm` (exported as `@texfolia/fmt/fmt_bg.wasm`), and `buildTexFmtConfig` is gone. `texfolia fmt` reports warnings with the code `fmt`, and formats or lints a single file without starting extra threads.
