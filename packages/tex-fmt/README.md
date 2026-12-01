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

## Options

Every `tex-fmt.toml` option that changes formatting is a typed field of
`TexFmtOptions`, named after the upstream key in camelCase, with upstream's
defaults:

| Field          | `tex-fmt.toml` key | Default        |
| -------------- | ------------------ | -------------- |
| `wrap`         | `wrap`             | `true`         |
| `wraplen`      | `wraplen`          | `80`           |
| `wrapmin`      | `wrapmin`          | `wraplen - 10` |
| `tabsize`      | `tabsize`          | `2`            |
| `tabchar`      | `tabchar`          | `"space"`      |
| `formatTables` | `format-tables`    | `false`        |
| `lists`        | `lists`            | `[]`           |
| `verbatims`    | `verbatims`        | `[]`           |
| `noIndentEnvs` | `no-indent-envs`   | `[]`           |
| `wrapChars`    | `wrap-chars`       | `[" "]`        |
| `verbosity`    | `verbosity`        | `"warn"`       |

Upstream's `check`, `print`, `fail-on-change` and `stdin` only apply to the
command-line tool, and the WebAssembly ignores them. See the
[documentation](https://docs.texfolia.com/developers/packages/tex-fmt/) for
what each option does and for loading the WebAssembly from your own URL.

## Development

Rebuilding the WebAssembly needs Docker. It compiles upstream
`WGUNDERWOOD/tex-fmt` v0.5.7 for `wasm32-unknown-unknown` with `--features wasm`.

```sh
bun run build:wasm
bun run build
bun test
```

The build also writes `src/wasm/config-keys.json`: every key upstream's config
parser reads. A test fails when those keys and `TexFmtOptions` drift apart, so
after bumping `TEX_FMT_VERSION`, rebuild and update the options to match.

## License

MIT
