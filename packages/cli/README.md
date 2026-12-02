# @texfolia/cli

The `texfolia` command. `texfolia fmt` formats LaTeX with upstream
[tex-fmt](https://github.com/WGUNDERWOOD/tex-fmt), running as WebAssembly
through `@texfolia/tex-fmt`, configured by the `[fmt]` table of
`texfolia.toml`.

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
```

Each file uses the nearest `texfolia.toml` in its folder or a parent:

```toml
[fmt]
wraplen = 100
format-tables = true
```

An invalid config stops `texfolia fmt` with exit status 2 before it formats
anything. `tex-fmt.toml` isn't read; move its keys under `[fmt]`.

## Development

```sh
bun run build
bun test
```

## License

MIT
