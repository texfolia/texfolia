# @texfolia/lint

A LaTeX linter with fixable rules, configured by the `[lint]` table of
`texfolia.toml`. It replaces ChkTeX and lacheck for everyday use: its rules
come from theirs and from l2tabu, but they run on Texfolia's Rust LaTeX
parser (natively in Node, as WebAssembly in browsers and Workers), so
comments, verbatim, math, URLs, labels and definitions don't trip them. It reports the shared Texfolia diagnostics
format, and its fixes are marked safe or unsafe.

The Texfolia editor and `texfolia lint`, from the `texfolia` package, run it. A
language server is planned after v1.

**Documentation:** [docs.texfolia.com/developers/packages/lint](https://docs.texfolia.com/developers/packages/lint/)

## Install

```sh
npm install @texfolia/lint
```

## Usage

```ts
import { formatDiagnostic } from "@texfolia/latex";
import { fix, lint, parseConfig } from "@texfolia/lint";

const { config } = parseConfig(configText);
const rules = config?.lint?.rules;

for (const diagnostic of lint(source, { path: "main.tex", rules }))
  console.log(formatDiagnostic(diagnostic));
// main.tex:4:12: warning[ellipsis]: Use \dots for an ellipsis; three periods are spaced too tightly

const { output } = fix(source, { rules }); // safe fixes; `unsafe: true` for all
```

Suppress a problem with a comment naming its rule:

```latex
Wait... % texfolia-ignore ellipsis
```

## Development

`bun run generate:rules-schema` writes the rules into `@texfolia/latex`'s
`texfolia.schema.json`, for completion of `[lint.rules]` codes; a test checks
it is current.

A test compares the checked-in WebAssembly in `src/wasm` with a native build of
the same Rust code, so refresh it when a change to the linter fails that test.
To refresh the checked-in bindings, install `wasm-bindgen-cli` 0.2.121
and the Rust `wasm32-unknown-unknown` target. From this package, run

```sh
bun run build:wasm
cp build/wasm/* src/wasm/
bun run build
bun run --cwd ../.. test --filter=@texfolia/lint
```

## License

MIT
