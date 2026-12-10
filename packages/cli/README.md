# texfolia

The native `texfolia` command. `texfolia fmt` formats LaTeX, configured by the
`[fmt]` table of `texfolia.toml`. `texfolia lint` finds and fixes problems
across all cores with `.gitignore` support, `\input`/`\include` tracking, and
file caching, configured by the `[lint]` table.

**Documentation:** [docs.texfolia.com/developers/packages/cli](https://docs.texfolia.com/developers/packages/cli/)

## Install

### Standalone installer (macOS & Linux)

```sh
curl -fsSL https://raw.githubusercontent.com/texfolia/texfolia/main/scripts/install.sh | sh
```

### Standalone installer (Windows PowerShell)

```powershell
irm https://raw.githubusercontent.com/texfolia/texfolia/main/scripts/install.ps1 | iex
```

### npm / Bun

```sh
npm install --save-dev texfolia@alpha
# or run directly:
npx texfolia lint
bunx texfolia fmt --check
```

The `texfolia` npm package installs the prebuilt native binary for your
platform via optional dependencies (`linux` x64/arm64 glibc & musl, `darwin`
x64/arm64, `win32` x64/arm64).

## Usage

```sh
texfolia fmt                  # every .tex, .bib, .sty and .cls file here
texfolia fmt main.tex chapters
texfolia fmt --check          # exit 1 if any file would change
cat main.tex | texfolia fmt --stdin
texfolia lint                 # every .tex and .ltx file here
texfolia lint --fix           # apply safe fixes; --unsafe-fixes for all
texfolia lsp                  # start the language server over stdio
texfolia init paper           # start a project from a starter (--list shows them)
```

With the npm package, set `TEXFOLIA_COMPILE_KEY` in your environment and run
`texfolia compile main.tex --output out/main.pdf` to build on Texfolia's TeX Live
compiler. [Cloud compilation guide](https://docs.texfolia.com/cloud-compilation/)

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
cargo test -p texfolia_cli
bun test packages/cli/bin/texfolia.test.js
```

## License

MIT
