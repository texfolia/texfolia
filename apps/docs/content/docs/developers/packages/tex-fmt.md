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

To format files from a terminal or CI, use the `texfolia fmt` command from
[`@texfolia/cli`](/developers/packages/cli/), which runs this package and
reads `texfolia.toml`.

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

`TexFmtResult` is `{ output: string; logs: string }`, where `logs` has one
message per line. It rejects if an option is invalid or tex-fmt returns
something unexpected.

Every `tex-fmt.toml` option that changes formatting has a typed field, named
after the upstream key in camelCase. Leave a field out to use upstream's
default.

| `TexFmtOptions` field | `tex-fmt.toml` key | Type                | Default        | Meaning                                                   |
| --------------------- | ------------------ | ------------------- | -------------- | --------------------------------------------------------- |
| `wrap`                | `wrap`             | `boolean`           | `true`         | Wrap long lines                                           |
| `wraplen`             | `wraplen`          | `number`            | `80`           | Line length for wrapping                                  |
| `wrapmin`             | `wrapmin`          | `number`            | `wraplen - 10` | Target minimum length of wrapped lines, at most `wraplen` |
| `tabsize`             | `tabsize`          | `number`            | `2`            | Indentation characters per level, 0 to 255                |
| `tabchar`             | `tabchar`          | `"space" \| "tab"`  | `"space"`      | Character to indent with, repeated `tabsize` times        |
| `formatTables`        | `format-tables`    | `boolean`           | `false`        | Align the columns of tables                               |
| `lists`               | `lists`            | `readonly string[]` | `[]`           | More environments formatted like `itemize`                |
| `verbatims`           | `verbatims`        | `readonly string[]` | `[]`           | More environments left exactly as written                 |
| `noIndentEnvs`        | `no-indent-envs`   | `readonly string[]` | `[]`           | More environments whose bodies aren't indented            |
| `wrapChars`           | `wrap-chars`       | `readonly string[]` | `[" "]`        | Single characters after which lines may be wrapped        |
| `verbosity`           | `verbosity`        | `TexFmtVerbosity`   | `"warn"`       | Which messages `logs` includes                            |

- `wrapmin` defaults to `wraplen` when `wraplen` is under 50.
- `lists`, `verbatims` and `noIndentEnvs` add to upstream's built-in
  environments: `itemize`, `enumerate`, `description`, `inlineroman` and
  `inventory` for lists, `verbatim`, `Verbatim`, `lstlisting`, `minted` and
  `comment` for verbatims, and `document` for no-indent environments.
- A non-empty `wrapChars` replaces the default, so include `" "` to keep
  wrapping at spaces.
- `TexFmtVerbosity` is `"error"`, `"warn"`, `"info"` or `"trace"`, or the
  upstream aliases `"quiet"` (`"error"`) and `"verbose"` (`"info"`).

Upstream's `check`, `print`, `fail-on-change` and `stdin` keys aren't options:
they tell the command-line tool what to do with files, and the WebAssembly
entry point ignores them. `texFmtConfigKeys` maps each field to its
`tex-fmt.toml` key.

Values tex-fmt can't read, such as a `tabsize` over 255, a negative length, or
a `wrapChars` entry longer than one character, throw a `RangeError` before
anything is formatted.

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
it. Throws a `RangeError` for a value tex-fmt can't read.

### `texFmtOptionsFromConfig(config): TexFmtOptions`

Converts options under their `tex-fmt.toml` names, such as the `[fmt]` table
of [`texfolia.toml`](/developers/packages/latex/#texfoliatoml), into
`TexFmtOptions`. Keys tex-fmt doesn't read are left out, and values are checked
when formatting. `TexFmtConfig` is the type of such an object.

```ts
import { parseConfig } from "@texfolia/latex";
import { formatLatex, texFmtOptionsFromConfig } from "@texfolia/tex-fmt";

const { config } = parseConfig(toml);
if (config) {
  const { output } = await formatLatex(
    source,
    texFmtOptionsFromConfig(config.fmt ?? {}),
  );
}
```

### `texFmtConfigKeys`

Maps each `TexFmtOptions` field to its `tex-fmt.toml` key, such as
`noIndentEnvs` to `no-indent-envs`.
