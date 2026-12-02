# @texfolia/cli

The `texfolia` command. `texfolia fmt` formats LaTeX with upstream
[tex-fmt](https://github.com/WGUNDERWOOD/tex-fmt), running as WebAssembly
through `@texfolia/tex-fmt`, configured by the `[fmt]` table of
`texfolia.toml`. `texfolia lint` finds and fixes problems with
`@texfolia/lint`, configured by the `[lint]` table.

**Documentation:** [docs.texfolia.com/developers/packages/cli](https://docs.texfolia.com/developers/packages/cli/)

## Install

```sh
npm install --save-dev @texfolia/cli
```

Needs Node 20 or later, or Bun.

## Usage

```sh
texfolia fmt                  # every .tex, .bib, .sty and .cls file here
texfolia fmt main.tex chapters
texfolia fmt --check          # exit 1 if any file would change
cat main.tex | texfolia fmt --stdin
texfolia lint                 # every .tex and .ltx file here
texfolia lint --fix           # apply safe fixes; --unsafe-fixes for all
```

Each file uses the nearest `texfolia.toml` in its folder or a parent:

```toml
[fmt]
wraplen = 100
format-tables = true

[lint.rules]
nonbreaking-space = "off"
```

An invalid config stops either command with exit status 2 before it changes
anything. `tex-fmt.toml` isn't read; move its keys under `[fmt]`.

## Development

```sh
bun run build
bun test
```

## License

MIT
