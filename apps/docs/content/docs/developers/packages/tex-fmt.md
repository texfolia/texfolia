---
title: "@texfolia/tex-fmt"
description: The tex-fmt LaTeX formatter, compiled to WebAssembly.
---

`@texfolia/tex-fmt` runs [tex-fmt](https://github.com/WGUNDERWOOD/tex-fmt), a
fast LaTeX formatter, as WebAssembly, with a typed wrapper. It formats
indentation, line wrapping, and optionally tables, in browsers, Node, and Bun.

The WebAssembly is a clean-room build of upstream tex-fmt v0.5.7, which is MIT
licensed.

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

The first call loads the WebAssembly module, and later calls reuse it. `logs`
holds tex-fmt's log messages.

To apply the result in an editor without moving the cursor, diff `source`
against `output` and apply only the changed ranges instead of replacing the
whole document.

## Loading the WebAssembly

By default, the module loads `tex_fmt_bg.wasm` from next to itself. Vite and
other modern bundlers emit it as a hashed asset automatically, and Node and Bun
read it from disk.

To host the file elsewhere, or pass a module you've already compiled, create a
formatter with `createTexFmt`:

```ts
import { createTexFmt } from "@texfolia/tex-fmt";

const formatter = createTexFmt({ wasmUrl: "/assets/tex_fmt_bg.wasm" });
await formatter.init(); // Optional: load ahead of the first format.
const { output } = await formatter.format(source, { tabsize: 2 });
```

The package also exports the file as `@texfolia/tex-fmt/tex_fmt_bg.wasm`.

## API reference

### `formatLatex(input: string, options?: TexFmtOptions): Promise<TexFmtResult>`

`TexFmtResult` is `{ output: string; logs: string }`. It rejects if tex-fmt
returns something unexpected.

| `TexFmtOptions` field | Type                | Default | Meaning                                       |
| --------------------- | ------------------- | ------- | --------------------------------------------- |
| `tabsize`             | `number`            | `2`     | Characters per indentation level              |
| `usetabs`             | `boolean`           | `false` | Indent with tabs                              |
| `wrap`                | `boolean`           | `true`  | Wrap long lines                               |
| `wraplen`             | `number`            | `80`    | Maximum line length when wrapping             |
| `wrapmin`             | `number`            | `70`    | Shortest line length before wrapping is tried |
| `lists`               | `readonly string[]` |         | More list environments                        |
| `verbatims`           | `readonly string[]` |         | More verbatim environments                    |
| `noIndentEnvs`        | `readonly string[]` |         | Environments whose bodies aren't indented     |
| `formatTables`        | `boolean`           | `false` | Align the columns of tables                   |

### `createTexFmt(options?: TexFmtInitOptions)`

Returns `{ init(): Promise<void>; format(input, options?): Promise<TexFmtResult> }`.

| `TexFmtInitOptions` field | Type                              | Meaning                                        |
| ------------------------- | --------------------------------- | ---------------------------------------------- |
| `wasmUrl`                 | `string \| URL`                   | Where to load `tex_fmt_bg.wasm` from           |
| `wasmModule`              | `InitInput \| Promise<InitInput>` | Bytes, a `Response`, or a `WebAssembly.Module` |

### `initTexFmt(options?: TexFmtInitOptions): Promise<void>`

Loads the module. Safe to call more than once: later calls reuse the first.

### `buildTexFmtConfig(options?: TexFmtOptions): string`

The `tex-fmt.toml` configuration for `options`, as the command-line tool reads
it.
