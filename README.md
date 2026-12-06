# Texfolia

A browser-based LaTeX workspace. Edit project files, check LaTeX errors, and compile a PDF without leaving the editor.

[Website](https://www.texfolia.com) · [Documentation](https://docs.texfolia.com) · [Quick start](#quick-start) · [System design](#system-design) · [Repository layout](#repository-layout)

> [!WARNING]
> Texfolia is pre-release. Features, APIs, and data formats may change without notice.

## Features

- LaTeX editing with syntax highlighting, folding, and completions for labels, citations, and file paths
- Real-time collaboration, review comments, and read-only share links
- Git commits, pushes, and pulls with a linked GitHub or GitLab repository
- An AI assistant that edits project files, with changes to review and revert
- Spell check in each project's language, with a personal dictionary
- TexFmt formatting and a Problems panel for editor, project, and compiler diagnostics
- Side-by-side Markdown and PDF preview
- Workspace themes, settings, and programmable shortcuts
- Projects from a blank file, a Git repository, or uploaded files and folders

## LaTeX toolchain

The formatter, linter, and parser behind the editor are MIT packages on npm.
They read the same `texfolia.toml`, so a project formats and lints the same way
in a terminal, in CI, and in the editor.

They're in alpha, published under npm's `alpha` tag:

```sh
npx texfolia@alpha fmt     # format every LaTeX file here
npx texfolia@alpha lint    # find and fix problems
```

| Package                                                                                            | What it does                                                   | Docs                                                                                          |
| -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| [`texfolia`](https://www.npmjs.com/package/texfolia)                                               | The `texfolia` command: `fmt` and `lint`                       | [cli](https://docs.texfolia.com/developers/packages/cli/)                                     |
| [`@texfolia/lint`](https://www.npmjs.com/package/@texfolia/lint)                                   | LaTeX linter with safe and unsafe fixes                        | [lint](https://docs.texfolia.com/developers/packages/lint/)                                   |
| [`@texfolia/fmt`](https://www.npmjs.com/package/@texfolia/fmt)                                     | Upstream tex-fmt as WebAssembly                                | [fmt](https://docs.texfolia.com/developers/packages/fmt/)                                     |
| [`@texfolia/latex`](https://www.npmjs.com/package/@texfolia/latex)                                 | Shared core: Lezer parser, `texfolia.toml`, diagnostics format | [latex](https://docs.texfolia.com/developers/packages/latex/)                                 |
| [`@texfolia/codemirror-lang-latex`](https://www.npmjs.com/package/@texfolia/codemirror-lang-latex) | LaTeX and BibTeX for CodeMirror 6                              | [codemirror-lang-latex](https://docs.texfolia.com/developers/packages/codemirror-lang-latex/) |

Report a problem with one of them using the
[toolchain package issue form](https://github.com/texfolia/texfolia/issues/new?template=package.yml).

## Quick start

Requires [Bun](https://bun.sh) `1.4.5`, [Docker](https://www.docker.com) with Compose, and the [Stripe CLI](https://docs.stripe.com/stripe-cli).

```sh
git clone https://github.com/texfolia/texfolia.git
cd texfolia
bun install
```

Follow the [first-run setup](docs/development/local-development.md) to
configure the app and initialize local storage. Start the apps with
`bun dev`. Create a project and press Cmd/Ctrl+S to save
and compile.

| App                                 | Run on its own         | URL                                     |
| ----------------------------------- | ---------------------- | --------------------------------------- |
| [Web app](apps/web/README.md)       | `bun run dev:web`      | [localhost:3000](http://localhost:3000) |
| [Docs site](apps/docs/README.md)    | `bun run dev:docs`     | [localhost:4322](http://localhost:4322) |
| [Compiler](apps/compiler/README.md) | `bun run dev:compiler` | `http://localhost:8080`                 |

Other root commands: `build`, `test`, `test:unit`, `typecheck`, `lint`, `format`,
`infra:start`, `infra:stop`, and `db:push`. Turbo runs workspace builds, tests, and type checks; `test:unit` runs every unit test from source in one parallel Bun run. Oxlint checks JavaScript and TypeScript. Bun formats the repository. Secrets, Stripe webhooks and the rest are covered in the
[local development guide](docs/development/local-development.md).

## System design

- **Browser:** a CodeMirror workspace, with workers for analysis, formatting, and spelling and an IndexedDB offline cache. The editor's wiring, spelling, and editor themes live in `#/lib/editor` (feature code is under `apps/web/src/lib`), and its framework-free LaTeX libraries (analysis, tables, symbols, math, commands, rich-text conversion, keymaps) are private `packages/*`; the shadcn primitives live in the private `@texfolia/ui` package (`packages/ui`); R2 source objects (keys, uploads, limits, garbage collection) live in `#/lib/storage`; the project aggregate (CRUD, file-tree nodes, paths, metadata, search, and owner/organization access) lives in `#/lib/projects`; the app's compile client (source deltas, the `/api/compile` handlers, build events, logs, and history) lives in `#/lib/compile`; Yjs collaboration (the room, protocol, browser cache, and drafts) lives in `#/lib/collaboration`; Git integrations (actions against a linked GitHub or GitLab remote, remote URL parsing, and the platform adapters) live in `#/lib/git`; Stripe billing (plans, checkout, the portal and webhooks, entitlements, and AI usage metering) lives in `#/lib/billing`; the AI assistant (chat runs, project tools, saved threads, skills, and the panel UI) lives in `#/lib/ai`.
- **Collaboration:** edits merge through Yjs in a Durable Object per project, then persist to R2.
- **Web app:** TanStack Start on Cloudflare Workers (`texfolia.com`). Serves the landing, templates, pricing, and policy pages alongside the authenticated workspace. PostgreSQL holds accounts, the file tree, and build records.
- **Compiler:** a Go service in a container image that runs latexmk with TeX Live for pdfLaTeX, XeLaTeX or LuaLaTeX, as each project chooses. It runs several compiles at once, each in a slot that keeps one project's sources and cache and runs TeX as its own account. The PDF streams back to the preview.

### Where editing and storage happen

```mermaid
flowchart TD
    subgraph Browser["Browser"]
        Editor["CodeMirror workspace"]
        Drafts[("IndexedDB offline cache")]
        Workers["Analysis and formatting workers"]
        Editor <-->|Offline Yjs updates| Drafts
        Editor <-->|Source, diagnostics, and edits| Workers
    end

    Editor <-->|Authenticated collaboration WebSocket| Collaboration["ProjectCollaboration Durable Object"]
    Collaboration <-->|Yjs snapshots and update journal| SQLite[("DO SQLite")]
    Collaboration -->|Persist merged text| R2[("Source R2 bucket")]
    Editor <-->|Projects, source saves, compile requests, and PDFs| App["TanStack Start product app"]
    App <-->|Read and write saved sources| R2
    App <-->|Accounts, file tree, source versions, and compile records| DB[("PostgreSQL")]
    App <-->|Optional social sign-in and billing| Services["OAuth providers and Stripe"]
    App <-->|Submit jobs, follow status, and fetch PDFs| Builds["ProjectBuilds Durable Object"]
    Builds <-->|Sources in, artifacts out| Compiler["Go compiler with TeX Live"]
```

### How a compile becomes a PDF

```mermaid
sequenceDiagram
    participant B as Browser
    participant W as Product app
    participant P as Project coordinator
    participant T as Compiler
    participant R as Artifact storage

    B->>W: Open project event socket
    W->>P: Attach after verifying project access
    P-->>B: Current revision and latest build metadata
    B->>W: Save sources, then request compile
    W->>P: Accept a revisioned source delta
    P->>P: Replace pending snapshot and debounce 300 ms
    P->>T: Cancel superseded run and wait for exit
    P->>T: Compile newest revision
    T-->>P: Stream PDF, then logs and artifacts
    P->>R: Stream each one to a new artifact generation
    P-->>W: Progressive PDF stream
    W-->>B: PDF bytes for the preview
    P-->>B: Push saved build metadata
    B->>W: Fetch job status or saved PDF
```

More detail: [contributor docs](docs/README.md), [web app architecture](apps/web/ARCHITECTURE.md), [project builds](apps/web/src/lib/builds/README.md), and the [compiler](apps/compiler/README.md).

## Repository layout

```text
apps/
  compiler/            Compile service: Go, latexmk and TeX Live in one container image
  docs/                docs.texfolia.com: user guides and package docs (Next.js + Fumadocs)
  web/                 TanStack Start app: landing, pricing, policies, auth, projects, and the compile endpoint
    src/lib/           App features: ai, auth, billing, builds, collaboration, comments,
                       compile, editor, email, git, projects, references, settings,
                       sharing, shortcuts, storage, theme, workspace
docs/                  Contributor docs: development, architecture, features, operations, records
packages/
  cli/                 The texfolia command: fmt and lint
  codemirror-keymaps/  Vim and Emacs keymaps for the editor (private)
  codemirror-lang-latex/ LaTeX and BibTeX language support for CodeMirror
  contracts/           Schemas and plan prices shared by the apps
  db/                  Drizzle schema, PostgreSQL client, and migrations
  fmt/                 LaTeX formatter: upstream tex-fmt as WebAssembly
  latex/               Toolchain core: Lezer parser, texfolia.toml config, diagnostics format
  latex-analysis/      Project-wide checks, outline, BibTeX keys, completions (private)
  latex-commands/      Editor commands for LaTeX formatting and headings (private)
  latex-math/          Math ranges and macros from the syntax tree (private)
  latex-prose/         LaTeX prose extraction with source ranges, word counts
  latex-symbols/       Symbol catalog and insert commands (private)
  latex-table/         Table and float snippets and insert commands (private)
  lint/                LaTeX linter with safe and unsafe fixes
  rich-text/           LaTeX and Markdown to ProseMirror and back (private)
  synctex/             SyncTeX reader for forward and inverse search
  tsconfig/            TypeScript settings every workspace extends
```

## Contributing

Texfolia is still in development and isn't accepting contributions yet. See
[CONTRIBUTING.md](.github/CONTRIBUTING.md), [SECURITY.md](.github/SECURITY.md) to report a
vulnerability, and [ACKNOWLEDGEMENTS.md](ACKNOWLEDGEMENTS.md) for the projects Texfolia builds on.

## License

Texfolia is licensed under the [MIT License](LICENSE).
