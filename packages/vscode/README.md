# Texfolia for VS Code

First-party VS Code extension for the [Texfolia](https://texfolia.com) LaTeX toolchain. Connects to `texfolia lsp` for formatting, lint diagnostics, quick fixes, fix-all on save, and live `texfolia.toml` reloading.

## Features

- **Formatting** for `.tex`, `.ltx`, `.bib`, `.sty`, and `.cls` files via `tex-fmt`, configured by the nearest `texfolia.toml`.
- **Lint diagnostics** for `.tex` and `.ltx` files in the Problems panel, updated incrementally as you type.
- **Quick fixes** from the lightbulb menu and **Fix all on save** (`source.fixAll.texfolia`).
- **Live `texfolia.toml` reload** when you edit or save your project configuration.

## Requirements

VS Code 1.85 or later. The extension bundles the native `texfolia` binary and
starts `texfolia lsp --stdio`, so there is nothing else to install on:

- Windows x64 and arm64
- macOS Intel and Apple silicon
- Linux x64 and arm64, glibc or musl (Alpine)

On other platforms the Marketplace installs a universal build without a
binary. Install the [texfolia CLI](https://docs.texfolia.com/developers/packages/cli/)
or set `texfolia.path`.

The extension uses the first `texfolia` it finds:

1. `texfolia.path` setting (supports `~` and workspace-relative paths)
2. The binary bundled with the extension
3. Workspace `node_modules/.bin/texfolia`
4. `PATH`

## Recommended VS Code settings

```json
{
  "[latex]": {
    "editor.defaultFormatter": "texfolia.texfolia-vscode",
    "editor.formatOnSave": true,
    "editor.codeActionsOnSave": {
      "source.fixAll.texfolia": "explicit"
    }
  },
  "[bibtex]": {
    "editor.defaultFormatter": "texfolia.texfolia-vscode",
    "editor.formatOnSave": true
  }
}
```

## Other editors

`texfolia lsp` works with any LSP client. See [Language server & editors](https://docs.texfolia.com/developers/lsp/) for Neovim, Helix, and others.

## Building from source

From the monorepo root:

```bash
bun install
cargo build --release -p texfolia_cli
bun run --cwd packages/vscode package -- --target linux-x64 --binary ../../target/release/texfolia
```

Without `--target`, it builds the universal VSIX with no bundled binary. Install the result in a clean profile:

```bash
code --profile "Texfolia Test" --install-extension packages/vscode/dist/texfolia-vscode-linux-x64-0.1.0.vsix
```

Releases are built and published by CI; see `docs/development/releasing-vscode.md` in the repository.
