# @texfolia/tex-fmt

The [tex-fmt](https://github.com/WGUNDERWOOD/tex-fmt) LaTeX formatter, compiled
to WebAssembly, with a TypeScript wrapper. A clean-room build of upstream MIT
tex-fmt.

**Documentation:** [docs.texfolia.com/developers/packages/tex-fmt](https://docs.texfolia.com/developers/packages/tex-fmt/)

## Install

```sh
npm install @texfolia/tex-fmt
```

## Usage

```ts
import { formatLatex } from "@texfolia/tex-fmt";

const { output, logs } = await formatLatex(
  "\\begin{itemize}\n\\item Hello\n\\end{itemize}\n",
  { tabsize: 2, wrap: true, wraplen: 80 },
);
```

See the [documentation](https://docs.texfolia.com/developers/packages/tex-fmt/)
for every option and for loading the WebAssembly from your own URL.

## Development

Rebuilding the WebAssembly needs Docker. It compiles upstream
`WGUNDERWOOD/tex-fmt` v0.5.7 for `wasm32-unknown-unknown` with `--features wasm`.

```sh
bun run build:wasm
bun run build
bun test
```

## License

MIT
