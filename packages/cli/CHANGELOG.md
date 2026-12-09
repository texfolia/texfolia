# texfolia

## 0.1.0-alpha.1

### Minor Changes

- 76155b7: Format LaTeX with Texfolia's own formatter instead of tex-fmt. It reads the same `[fmt]` settings and matches tex-fmt's output on most documents, but never changes what a document prints: it doesn't split lines where that adds a space, keeps a comment after `\\%` a comment, and formats idempotently. It is faster than tex-fmt for every file size, and the WebAssembly module is 27 KB instead of 367 KB (Brotli). `@texfolia/fmt` adds `formatEdits`, which returns only the ranges that change; its warnings in `logs` are now `Line N: message`, the module is `fmt_bg.wasm` (exported as `@texfolia/fmt/fmt_bg.wasm`), and `buildTexFmtConfig` is gone. `texfolia fmt` reports warnings with the code `fmt`, and formats or lints a single file without starting extra threads.
- 99b6a29: Add `texfolia init [folder]`, which starts a local LaTeX project from one of the web app's built-in starters (`article`, `two-column`, `thesis`, `slides`). It asks which starter to use on a terminal, or takes `--template <id>`; `--list` shows the ids. It writes the starter's files and `texfolia.toml`, plus a `.gitignore` for LaTeX's build output and a VS Code extension recommendation, and writes nothing if any starter file already exists. The starters are built into the binary, so it works offline.
- 6520daf: `texfolia.toml` gains `[compile]` (`main`, `engine`) and `[spelling]` (`language`, `grammar`), the project settings the Texfolia editor used to keep in its database. `@texfolia/latex` adds `editConfig` and `applyConfigEdit`, which change one key and keep the file's comments and layout as written, and the JSON Schema covers the new tables. The `texfolia` command and language server accept the new tables instead of reporting them as unknown keys.

### Patch Changes

- 12a2ceb: The package homepages, READMEs and the `texfolia.toml` schema's documentation links point to docs.texfolia.com.
- 84e0fe0: `texfolia.toml` is read by one parser everywhere: the Rust core's. `@texfolia/lint` adds `parseConfig(text, path?)`, which runs it natively in Node and as WebAssembly in browsers and in Cloudflare Workers (a new `workerd` export imports the `.wasm` file as a module), and returns unknown `[lint.rules]` codes as warnings, so `lintConfigDiagnostics` is gone. `@texfolia/latex` drops its Valibot config schemas and `parseConfig`, keeping the types, `compileEngines`, `spellingLanguages`, and new `ruleLevels` and `isRuleLevel`. Its `schemas/texfolia.schema.json` is now written by hand for editors, with defaults, every lint rule code, and Taplo help, and is tested against the parser's fixtures. Config errors point at the key or array item they're about, report every unknown key, come in file order, and read more plainly, such as `fmt.tabsize: Expected a whole number from 0 to 255, found 300`; `texfolia lsp` now warns about unknown rule codes in `texfolia.toml` as well.

## 0.1.0-alpha.0

### Minor Changes

- 4c47477: Add the `texfolia` package with `texfolia fmt`, which formats LaTeX with upstream tex-fmt on WebAssembly and reads the `[fmt]` table of `texfolia.toml`. `@texfolia/fmt` adds `texFmtOptionsFromConfig` and the `TexFmtConfig` type to turn `tex-fmt.toml`-style keys into `TexFmtOptions`.
- dd71e8e: Add `@texfolia/lint`, a LaTeX linter with 21 rules from ChkTeX, lacheck and l2tabu, safe and unsafe fixes, `[lint.rules]` levels from `texfolia.toml`, and `% texfolia-ignore` suppressions. The `texfolia` package adds `texfolia lint [--fix] [--unsafe-fixes]`. In the editor, **Fix all** applies every safe fix in a file. `@texfolia/latex` adds a `safe` flag to diagnostic fixes, `applyFixes` and `fixEdits`, parses brackets in math as delimiters so `\left[ … \right]` no longer swallows what follows, and lets `checkSyntax` accept math inside text inside math, as in `\(\text{3$\times$3}\)`. `@texfolia/codemirror-lang-latex` labels unsafe fixes in `toCodeMirrorDiagnostic`.

### Patch Changes

- Updated dependencies [7de5be6]
- Updated dependencies [3c69c54]
- Updated dependencies [4c47477]
- Updated dependencies [dd71e8e]
  - @texfolia/fmt@0.1.0-alpha.0
  - @texfolia/latex@0.1.0-alpha.0
  - @texfolia/lint@0.1.0-alpha.0
