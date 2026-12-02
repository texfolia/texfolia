# Editor

Editor tooling for the product app's CodeMirror workspace. The workspace UI
(Dockview panels, file tree, preview, status bar) and the React hooks that
drive it stay in `src/routes` and `src/hooks`.

| Entry point                       | Contents                                                                                            |
| --------------------------------- | --------------------------------------------------------------------------------------------------- |
| `@texfolia/latex`                 | Toolchain core: Lezer LaTeX and BibTeX grammars, `checkSyntax`, `texfolia.toml`, shared diagnostics |
| `@texfolia/codemirror-lang-latex` | CodeMirror language support on those grammars: `.bst`, highlighting, folding, linter, completions   |
| `@texfolia/lint`                  | The linter the editor runs, with safe and unsafe fixes                                              |
| `@texfolia/tex-fmt`               | WebAssembly build and TypeScript wrapper for upstream MIT `tex-fmt`                                 |
| `@texfolia/latex-prose`           | Prose extraction with source ranges, texcount-style word counts, and spellcheck word spans          |
| `@texfolia/synctex`               | SyncTeX reader: source line to PDF boxes and back, checked against the `synctex` tool               |
| `@texfolia/latex-analysis`        | Project analysis and its worker logic, `LatexAnalyzer`, completions, outline, BibTeX keys           |
| `@texfolia/latex-table`           | Table and float (figure, table) snippets and the commands that insert them                          |
| `@texfolia/latex-symbols`         | The symbol catalog, its search, and symbol and package insertion                                    |
| `@texfolia/latex-math`            | Math ranges and `\newcommand` macros from the syntax tree                                           |
| `@texfolia/latex-commands`        | Toggle commands such as `\textbf` and section headings                                              |
| `@texfolia/codemirror-keymaps`    | Vim and Emacs: names, the chords each binds, lazy loading, and the undo hook for Yjs history        |
| `#/lib/editor/latex/*`            | Editor language (lint and project problems), formatting, SyncTeX, and the worker entries            |
| `#/lib/editor/math/*`             | Lazy KaTeX equation renderer and CodeMirror hover/cursor preview tooltip extension                  |
| `#/lib/editor/spelling/*`         | The spell checker, its worker, prose extraction, dictionaries, and the CodeMirror lint extension    |
| `#/lib/editor/themes/*`           | The curated theme catalog, appearance schema, and CodeMirror theme extensions                       |

The `@texfolia/latex-*`, `rich-text` and `codemirror-keymaps` packages are
private workspace packages (NAT-530): they hold framework-free libraries the app
imports, and aren't published. See
[docs/architecture/web-packages.md](../../../../../docs/architecture/web-packages.md).

`@texfolia/codemirror-lang-latex` handles one file's syntax: parsing,
highlighting, folding, basic completions, and syntax lint. Anything that needs
the rest of the project (other files, labels, citations, the outline, packages)
lives in `@texfolia/latex-analysis`.

Workers are created with `new URL("./x.worker.ts", import.meta.url)` in
`latex/workers.ts`, so the app's Vite build emits each one as its own asset.
`analysis.worker.ts` only wires `createProjectAnalysisWorker` from
`@texfolia/latex-analysis/worker` to the worker and loads the package command
catalog. Every editor tab
shares one format worker and one spelling worker, and `LatexAnalyzer` keeps one
analysis worker per workspace while files come and go. A worker that fails is
terminated and replaced on the next request. The format worker uses
`@texfolia/tex-fmt` (whose WASM asset is bundled by Vite) and the spelling
worker loads `dictionaries/` from the app's origin; the app copies spelling
dictionaries before `dev` and `build`.

Compile integration (build history, compile logs, source sync, shared PDFs) is
not part of this feature. It lives in `#/lib/compile`.

## Theme catalog

`themes/theme-catalog.ts` holds the curated theme metadata. Every page loads
`themes.ts` and the catalog to apply the theme's colors, so they must import
neither CodeMirror nor Valibot. Only pages with an editor load
`theme-extensions.ts`; a test checks this.

## Checks

```sh
bun test apps/web/src/lib/editor
bun run --filter '@texfolia/latex-*' test
```

`bun run --cwd apps/web test:editor-runtime` runs the workspace in a browser and
checks what typing renders, undo across settings and access changes, the
clipboard, worker counts, and layout writes.
`test:editor-features` uses the same fixture (`test/editor-runtime/harness.ts`) to
check previews, the main document, go to file, and the assistant's changes. Set
`SCREENSHOT_DIR` to save its screenshots.

The SyncTeX fixture in `apps/web/test/fixtures/synctex` is also used by the
`test:synctex` browser suite.
