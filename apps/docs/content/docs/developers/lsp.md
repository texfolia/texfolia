---
title: Language server & editors
description: Use texfolia lsp in VS Code, Neovim, Helix, and any other LSP client for LaTeX formatting and linting.
---

`texfolia lsp` runs a Language Server Protocol (LSP) server over stdio, exposing
the same formatter and incremental linter as [`texfolia`](/developers/packages/cli/)
and the Texfolia web editor.

## What it provides

- **Formatting** (`textDocument/formatting`) for `.tex`, `.ltx`, `.bib`, `.sty`,
  and `.cls` files via upstream `tex-fmt`, configured by the nearest
  [`texfolia.toml`](/developers/packages/latex/#texfoliatoml).
- **Lint diagnostics** (`textDocument/publishDiagnostics`) for `.tex` and `.ltx`
  files in the shared diagnostics format, updated incrementally on every edit.
- **Quick fixes** (`quickfix`) from rule auto-fixes, with unsafe fixes labeled
  explicitly.
- **Fix all on save** (`source.fixAll.texfolia`) to apply all safe fixes in one
  step.
- **Live config reload** whenever `texfolia.toml` is created, edited, saved, or
  deleted. Parse errors in `texfolia.toml` are reported as diagnostics on the
  config file itself.

Compile-log diagnostics are not part of the language server.

## Install the CLI

The language server is built into the `texfolia` binary:

```sh
npm install -g texfolia@alpha
```

Or use the standalone installer from [`texfolia`](/developers/packages/cli/).
Verify it is on your `PATH`:

```sh
texfolia lsp --help
```

## VS Code

The first-party VS Code extension lives in `packages/vscode` in the monorepo and
connects directly to `texfolia lsp --stdio`.

### Resolve order

The extension looks for `texfolia` in this order:

1. `texfolia.path` setting (supports `~` and workspace-relative paths)
2. Workspace `node_modules/.bin/texfolia`
3. `PATH`

### Recommended settings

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

### Build and install locally

```sh
bun install
bun run --cwd packages/vscode package
code --install-extension packages/vscode/dist/texfolia-vscode.vsix
```

## Neovim

### Neovim 0.11+ (`vim.lsp.config`)

Add this to your `init.lua`:

```lua
vim.lsp.config("texfolia", {
  cmd = { "texfolia", "lsp", "--stdio" },
  filetypes = { "tex", "plaintex", "latex", "bib", "bibtex" },
  root_markers = { "texfolia.toml", ".git" },
})

vim.lsp.enable("texfolia")
```

To run safe fixes and format on save:

```lua
vim.api.nvim_create_autocmd("BufWritePre", {
  pattern = { "*.tex", "*.ltx", "*.bib", "*.sty", "*.cls" },
  callback = function(args)
    local clients = vim.lsp.get_clients({ bufnr = args.buf, name = "texfolia" })
    if #clients == 0 then
      return
    end
    vim.lsp.buf.code_action({
      context = { only = { "source.fixAll.texfolia" }, diagnostics = {} },
      apply = true,
    })
    vim.lsp.buf.format({ bufnr = args.buf, name = "texfolia" })
  end,
})
```

### Older Neovim (`nvim-lspconfig`)

```lua
local lspconfig = require("lspconfig")
local configs = require("lspconfig.configs")

if not configs.texfolia then
  configs.texfolia = {
    default_config = {
      cmd = { "texfolia", "lsp", "--stdio" },
      filetypes = { "tex", "plaintex", "latex", "bib", "bibtex" },
      root_dir = lspconfig.util.root_pattern("texfolia.toml", ".git"),
      single_file_support = true,
    },
  }
end

lspconfig.texfolia.setup({})
```

## Helix

Add to `~/.config/helix/languages.toml`:

```toml
[language-server.texfolia]
command = "texfolia"
args = ["lsp", "--stdio"]

[[language]]
name = "latex"
language-servers = ["texfolia"]
auto-format = true

[[language]]
name = "bibtex"
language-servers = ["texfolia"]
auto-format = true
```

## Any other LSP client

Start the server over stdio:

```sh
texfolia lsp --stdio
```

Optional flags:

| Option            | Meaning                                                     |
| ----------------- | ----------------------------------------------------------- |
| `--stdio`         | Communicate over standard input and output (default)        |
| `--config <path>` | Use this config file instead of the nearest `texfolia.toml` |
| `-h`, `--help`    | Show help                                                   |
