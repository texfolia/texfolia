---
title: Language server & editors
description: Use texfolia lsp in VS Code, Zed, Neovim, Helix, and any other LSP client for LaTeX formatting and linting.
---

`texfolia lsp` runs a Language Server Protocol (LSP) server over stdio, exposing
the same formatter and incremental linter as [`texfolia`](/developers/packages/cli/)
and the Texfolia web editor.

## What it provides

- **Formatting** (`textDocument/formatting`) for `.tex`, `.ltx`, `.bib`, `.sty`,
  and `.cls` files, configured by the nearest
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

Install **Texfolia** (`Texfolia.texfolia-vscode`) from the
[Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=Texfolia.texfolia-vscode):

```sh
code --install-extension Texfolia.texfolia-vscode
```

The extension bundles the `texfolia` binary for your platform, so you don't
need to install the CLI separately. It starts `texfolia lsp --stdio` for LaTeX
and BibTeX files and for any workspace with a `texfolia.toml`.

### Supported platforms

| Platform                     | Architectures                      | Requirements                                  |
| ---------------------------- | ---------------------------------- | --------------------------------------------- |
| Windows                      | x64, arm64                         | Windows 10 or later                           |
| macOS                        | Intel (x64), Apple silicon (arm64) | macOS 11 or later                             |
| Linux (glibc or musl/Alpine) | x64, arm64                         | none; the bundled binary is statically linked |

All platforms need VS Code 1.85 or later. On any other platform, the
Marketplace installs the universal build, which has no bundled binary. Install
the CLI and put it on your `PATH`, or set `texfolia.path`.

### Which binary it runs

The extension uses the first `texfolia` it finds:

1. The `texfolia.path` setting (supports `~` and workspace-relative paths),
   such as a local `target/release/texfolia` build
2. The binary bundled with the extension
3. Workspace `node_modules/.bin/texfolia`
4. `PATH`

Run **Texfolia: Show Output** to see which one started, and **Texfolia: Restart
Language Server** after changing it.

### Recommended settings

```json
{
  "[latex]": {
    "editor.defaultFormatter": "Texfolia.texfolia-vscode",
    "editor.formatOnSave": true,
    "editor.codeActionsOnSave": {
      "source.fixAll.texfolia": "explicit"
    }
  },
  "[bibtex]": {
    "editor.defaultFormatter": "Texfolia.texfolia-vscode",
    "editor.formatOnSave": true
  }
}
```

### Build from source

```sh
bun install
cargo build --release -p texfolia_cli
bun run --cwd apps/vscode package -- --target linux-x64 --binary ../../target/release/texfolia
code --install-extension apps/vscode/dist/texfolia-vscode-linux-x64-0.1.0.vsix
```

## Zed

The Texfolia dev extension uses Zed's LaTeX extension for syntax highlighting.
It runs the local `texfolia lsp --stdio` command, which reads the nearest
`texfolia.toml` for formatting and lint diagnostics.

Build the CLI from the repository root with `cargo build --release -p texfolia_cli`.
In Zed, install the **LaTeX** extension, then run **zed: install dev extension**
and select `apps/zed`. Open the LaTeX project folder and add these settings to
`.zed/settings.json`.

```json
{
  "lsp": {
    "texfolia": {
      "binary": { "path": "/absolute/path/to/texfolia/target/release/texfolia" }
    }
  },
  "languages": {
    "LaTeX": {
      "language_servers": ["texfolia"],
      "formatter": { "language_server": { "name": "texfolia" } }
    }
  }
}
```

If `texfolia` is on Zed's `PATH`, omit the `lsp` block. Use `latexmk` and your
PDF viewer for local builds. The repository includes a sample project with a
Zed build task. [Zed extension setup and sample project](https://github.com/texfolia/texfolia/tree/main/apps/zed)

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
