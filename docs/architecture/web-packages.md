# Private workspace packages

Framework-free libraries that `apps/web` used to keep in `src/lib` live in
private workspace packages under `packages/*` (NAT-530, decided by Nate on
2026-12-02). The shadcn primitives from `src/components/ui` followed in
`@texfolia/ui` (NAT-555). They are there for separation of concerns, not for publishing.

| Package                        | Holds                                                                                           |
| ------------------------------ | ----------------------------------------------------------------------------------------------- |
| `@texfolia/latex-analysis`     | Project checks, the analysis worker's logic, `LatexAnalyzer`, outline, BibTeX keys, completions |
| `@texfolia/latex-table`        | `tableToLatex`, figure and table float snippets, and their insert commands                      |
| `@texfolia/latex-symbols`      | The symbol catalog, search, and symbol and package insertion                                    |
| `@texfolia/latex-math`         | Math ranges and macro extraction (not the KaTeX preview)                                        |
| `@texfolia/latex-commands`     | Toggle commands (`\textbf` …) and section headings                                              |
| `@texfolia/rich-text`          | LaTeX and Markdown to ProseMirror and back, with source maps                                    |
| `@texfolia/codemirror-keymaps` | Vim and Emacs names, chords, lazy loading, and the history hook                                 |
| `@texfolia/ui`                 | shadcn components (Base Nova), `useIsMobile`, and the shared theme stylesheet                   |

## Conventions

They follow `@texfolia/contracts` and `@texfolia/db`, not the public-shaped
toolchain packages:

- `"private": true`, no `publishConfig`, no build step, no docs page. `exports`
  point at TypeScript sources, which the app's Vite build and Bun's test runner
  read directly. Each is in the Changesets `ignore` list.
- They aren't published to npm (NAT-490); only the toolchain packages are.
- CodeMirror and Tiptap are peer dependencies, so the app keeps one copy of
  each: CodeMirror's `instanceof` checks and facets break with two.
- Tests live in each package's `test/` and run with `bun test`.
- A package exposes a separate entry where callers differ in what they load:
  `@texfolia/latex-analysis/worker` and `./completion`,
  `@texfolia/codemirror-keymaps/extension` (the shortcut code loads the chord
  lists on every page without CodeMirror), and `@texfolia/rich-text/latex`,
  `./markdown` and `./source-map`.
- `@texfolia/ui` lists its component packages under `dependencies`, with only
  React and Tailwind as peers, because the shadcn CLI installs a component's
  packages in the workspace the component goes to.

## What stays in the app

- **Worker entries.** Vite emits a worker only for
  `new URL("./x.worker.ts", import.meta.url)` relative to the importing file,
  so `analysis.worker.ts` stays in `apps/web/src/lib/editor/latex/` and wires
  `createProjectAnalysisWorker` to `self`. It also fetches the app's
  `latex-packages.json`, which the package doesn't know about.
- **The editor language** (`language.ts`) merges lint, project and compile
  problems and adds app actions (Add reference, Fix with AI).
- **The Yjs binding** for the visual editor (`lib/rich-text/binding.ts`,
  `decorations.ts`, `formats.ts`): it ties collaboration to the editor.
- **The KaTeX preview** (`lib/editor/math`), spelling (waits on NAT-522),
  themes, formatting and SyncTeX wrappers, the PDF viewer, and app services
  (AI, billing, Git, builds, compile, collaboration, auth).
- **Editor, AI and feature UI.** `@texfolia/ui` holds only shadcn primitives
  (NAT-555). Compositions such as the assistant's `ModelSelector`, `Tool` and
  `Reasoning` stay next to their route. The shadcn registry (NAT-529) was
  dropped.

## Choices

- **`floats.ts` is in `@texfolia/latex-table`** (Nate). Floats import the table
  types, and both are insert commands for the Insert menu; analysis is about
  reading the project.
- **`commands.ts` has its own package** (not confirmed). The issue first put it with analysis,
  but toggling `\textbf` is an editing command with no analysis in it.
- **Problems use the shared `Diagnostic`.** See
  [LaTeX toolchain core](latex-toolchain.md#project-analysis-diagnostics).
