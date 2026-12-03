# Texfolia for VS Code

First-party VS Code extension for the [Texfolia](https://texfolia.com) LaTeX toolchain. Connects to `texfolia lsp` for formatting, lint diagnostics, quick fixes, fix-all on save, and live `texfolia.toml` reloading.

## Features

- **Formatting** for `.tex`, `.ltx`, `.bib`, `.sty`, and `.cls` files via `tex-fmt`, configured by the nearest `texfolia.toml`.
- **Lint diagnostics** for `.tex` and `.ltx` files in the Problems panel, updated incrementally as you type.
- **Quick fixes** from the lightbulb menu and **Fix all on save** (`source.fixAll.texfolia`).
- **Live `texfolia.toml` reload** when you edit or save your project configuration.

## Requirements

The extension spawns the native `texfolia` CLI (`texfolia lsp --stdio`). Install it globally or in your project:

```bash
npm install -g texfolia
```

The extension locates `texfolia` in this order:

1. `texfolia.path` setting (supports `~` and workspace-relative paths)
2. Workspace `node_modules/.bin/texfolia`
3. `PATH`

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

## Building and packaging locally

From the monorepo root:

```bash
bun install
bun run --cwd packages/vscode package
```

Install the generated `packages/vscode/dist/texfolia-vscode.vsix` in a clean VS Code profile:

```bash
code --profile "Texfolia Test" --install-extension packages/vscode/dist/texfolia-vscode.vsix
```
