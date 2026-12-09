# @texfolia/fmt

## 0.1.0-alpha.1

### Minor Changes

- 76155b7: Format LaTeX with Texfolia's own formatter instead of tex-fmt. It reads the same `[fmt]` settings and matches tex-fmt's output on most documents, but never changes what a document prints: it doesn't split lines where that adds a space, keeps a comment after `\\%` a comment, and formats idempotently. It is faster than tex-fmt for every file size, and the WebAssembly module is 27 KB instead of 367 KB (Brotli). `@texfolia/fmt` adds `formatEdits`, which returns only the ranges that change; its warnings in `logs` are now `Line N: message`, the module is `fmt_bg.wasm` (exported as `@texfolia/fmt/fmt_bg.wasm`), and `buildTexFmtConfig` is gone. `texfolia fmt` reports warnings with the code `fmt`, and formats or lints a single file without starting extra threads.

### Patch Changes

- 12a2ceb: The package homepages, READMEs and the `texfolia.toml` schema's documentation links point to docs.texfolia.com.

## 0.1.0-alpha.0

### Minor Changes

- 7de5be6: Initial public MIT releases of `@texfolia/codemirror-lang-latex` and `@texfolia/fmt`.
- 4c47477: Add the `texfolia` package with `texfolia fmt`, which formats LaTeX with upstream tex-fmt on WebAssembly and reads the `[fmt]` table of `texfolia.toml`. `@texfolia/fmt` adds `texFmtOptionsFromConfig` and the `TexFmtConfig` type to turn `tex-fmt.toml`-style keys into `TexFmtOptions`.
