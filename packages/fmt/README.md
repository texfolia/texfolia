# @texfolia/fmt

Texfolia's LaTeX formatter, compiled to WebAssembly, with a TypeScript
wrapper. It's the formatter `texfolia fmt` runs natively, written in Rust in
`crates/texfolia_core`, and its settings are
[tex-fmt](https://github.com/WGUNDERWOOD/tex-fmt)'s.

**Documentation:** [docs.texfolia.com/developers/packages/fmt](https://docs.texfolia.com/developers/packages/fmt/)

## Install

```sh
npm install @texfolia/fmt
```

## Usage

```ts
import { formatEdits, formatLatex } from "@texfolia/fmt";

const { output, logs } = await formatLatex(
  "\\begin{itemize}\n\\item Hello\n\\end{itemize}\n",
  { tabsize: 2, wrap: true, wraplen: 80 },
);

// In an editor: only the ranges that change, in UTF-16 offsets.
const { edits } = await formatEdits(source, { tabsize: 2 });
```

## Options

Every formatting key of `texfolia.toml`'s `[fmt]` table (tex-fmt's
`tex-fmt.toml` keys) is a typed field of `TexFmtOptions`, in camelCase:

| Field          | `[fmt]` key      | Default        |
| -------------- | ---------------- | -------------- |
| `wrap`         | `wrap`           | `true`         |
| `wraplen`      | `wraplen`        | `80`           |
| `wrapmin`      | `wrapmin`        | `wraplen - 10` |
| `tabsize`      | `tabsize`        | `2`            |
| `tabchar`      | `tabchar`        | `"space"`      |
| `formatTables` | `format-tables`  | `false`        |
| `lists`        | `lists`          | `[]`           |
| `verbatims`    | `verbatims`      | `[]`           |
| `noIndentEnvs` | `no-indent-envs` | `[]`           |
| `wrapChars`    | `wrap-chars`     | `[" "]`        |
| `verbosity`    | `verbosity`      | `"warn"`       |

See the [documentation](https://docs.texfolia.com/developers/packages/fmt/)
for what each option does, how the output differs from tex-fmt's, and loading
the WebAssembly from your own URL.

## Development

To refresh the checked-in bindings, install `wasm-bindgen-cli` 0.2.121
and the Rust `wasm32-unknown-unknown` target. From this package, run

```sh
bun run build:wasm
cp build/wasm/* src/wasm/
bun run build
bun run test
```

## License

MIT
