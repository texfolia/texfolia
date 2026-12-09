# @texfolia/lint

## 0.1.0-alpha.1

### Minor Changes

- 84e0fe0: `texfolia.toml` is read by one parser everywhere: the Rust core's. `@texfolia/lint` adds `parseConfig(text, path?)`, which runs it natively in Node and as WebAssembly in browsers and in Cloudflare Workers (a new `workerd` export imports the `.wasm` file as a module), and returns unknown `[lint.rules]` codes as warnings, so `lintConfigDiagnostics` is gone. `@texfolia/latex` drops its Valibot config schemas and `parseConfig`, keeping the types, `compileEngines`, `spellingLanguages`, and new `ruleLevels` and `isRuleLevel`. Its `schemas/texfolia.schema.json` is now written by hand for editors, with defaults, every lint rule code, and Taplo help, and is tested against the parser's fixtures. Config errors point at the key or array item they're about, report every unknown key, come in file order, and read more plainly, such as `fmt.tabsize: Expected a whole number from 0 to 255, found 300`; `texfolia lsp` now warns about unknown rule codes in `texfolia.toml` as well.

### Patch Changes

- 12a2ceb: The package homepages, READMEs and the `texfolia.toml` schema's documentation links point to docs.texfolia.com.
- Updated dependencies [12a2ceb]
- Updated dependencies [22c299f]
- Updated dependencies [84e0fe0]
- Updated dependencies [6520daf]
  - @texfolia/latex@0.1.0-alpha.1

## 0.1.0-alpha.0

### Minor Changes

- dd71e8e: Add `@texfolia/lint`, a LaTeX linter with 21 rules from ChkTeX, lacheck and l2tabu, safe and unsafe fixes, `[lint.rules]` levels from `texfolia.toml`, and `% texfolia-ignore` suppressions. The `texfolia` package adds `texfolia lint [--fix] [--unsafe-fixes]`. In the editor, **Fix all** applies every safe fix in a file. `@texfolia/latex` adds a `safe` flag to diagnostic fixes, `applyFixes` and `fixEdits`, parses brackets in math as delimiters so `\left[ … \right]` no longer swallows what follows, and lets `checkSyntax` accept math inside text inside math, as in `\(\text{3$\times$3}\)`. `@texfolia/codemirror-lang-latex` labels unsafe fixes in `toCodeMirrorDiagnostic`.

### Patch Changes

- Updated dependencies [3c69c54]
- Updated dependencies [dd71e8e]
  - @texfolia/latex@0.1.0-alpha.0
