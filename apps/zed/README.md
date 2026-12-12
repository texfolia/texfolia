# Texfolia for Zed

The Texfolia dev extension runs `texfolia lsp --stdio` for LaTeX diagnostics
and formatting. The language server reads the nearest `texfolia.toml` for each
file. Zed's LaTeX extension provides syntax highlighting.

## Install the dev extension

1. Install Rust with rustup. Build the Texfolia binary from the repository root.

   ```sh
   cargo build --locked --release -p texfolia_cli
   ```

2. In Zed, install the **LaTeX** extension from the Extensions panel.
3. Run **zed: install dev extension** in the command palette and select `apps/zed`.
   Zed builds the extension for `wasm32-wasip2`. [Zed dev extension documentation](https://zed.dev/docs/extensions/developing-extensions)
4. Open your LaTeX project folder in Zed. Add these settings to the project's
   `.zed/settings.json` and substitute the absolute path to your binary.

   ```json
   {
     "lsp": {
       "texfolia": {
         "binary": {
           "path": "/absolute/path/to/texfolia/target/release/texfolia"
         }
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

   If `texfolia` is on Zed's `PATH`, omit the `lsp` block. The `language_servers`
   list enables Texfolia for the project and prevents TexLab from starting. To use
   both servers, include `texlab` in the list and keep the formatter set to `texfolia`.

## Try the sample project

1. Open [examples/latex](examples/latex) as a project in Zed. The project settings
   already select Texfolia. Add your binary path if needed.
2. Open `main.tex`. Zed marks `...` as an `ellipsis` error because the project's
   `texfolia.toml` sets `ellipsis = "error"`.
3. Run **editor: format**. The `\item` line is indented four spaces because
   `texfolia.toml` sets `tabsize = 4`.
4. Install a TeX distribution with `latexmk`. Run **task: spawn**, then select
   **Build LaTeX PDF**. Open `out/main.pdf` in your PDF viewer.

Use the **Build LaTeX PDF** task as a starting point for your own `.zed/tasks.json`.
Set the main TeX file and engine flags for your project. [Zed task documentation](https://zed.dev/docs/tasks)
