---
"@texfolia/latex": minor
"@texfolia/lint": minor
"texfolia": patch
---

`texfolia.toml` is read by one parser everywhere: the Rust core's. `@texfolia/lint` adds `parseConfig(text, path?)`, which runs it natively in Node and as WebAssembly in browsers and in Cloudflare Workers (a new `workerd` export imports the `.wasm` file as a module), and returns unknown `[lint.rules]` codes as warnings, so `lintConfigDiagnostics` is gone. `@texfolia/latex` drops its Valibot config schemas and `parseConfig`, keeping the types, `compileEngines`, `spellingLanguages`, and new `ruleLevels` and `isRuleLevel`. Its `schemas/texfolia.schema.json` is now written by hand for editors, with defaults, every lint rule code, and Taplo help, and is tested against the parser's fixtures. Config errors point at the key or array item they're about, report every unknown key, come in file order, and read more plainly, such as `fmt.tabsize: Expected a whole number from 0 to 255, found 300`; `texfolia lsp` now warns about unknown rule codes in `texfolia.toml` as well.
