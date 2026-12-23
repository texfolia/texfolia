# Texfolia

A browser-based LaTeX workspace. Edit project files, check LaTeX errors, and compile a PDF without leaving the editor.

[Website](https://www.texfolia.com) · [Documentation](https://docs.texfolia.com) · [Quick start](#quick-start) · [System design](#system-design) · [Repository layout](#repository-layout)

> [!WARNING]
> Texfolia is pre-release. Features, APIs, and data formats may change without notice.

## Features

- LaTeX editing with syntax highlighting, folding, and completions for labels, citations, and file paths
- Real-time collaboration, review comments, and read-only share links
- Git commits, pushes, and pulls with a linked GitHub or GitLab repository
- A built-in AI agent that edits LaTeX, checks builds, and looks up citations. Review and revert its file edits in chat.
- Spell check in each project's language, with a personal dictionary
- Formatting and a Problems panel for editor, project, and compiler diagnostics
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
| [`@texfolia/fmt`](https://www.npmjs.com/package/@texfolia/fmt)                                     | LaTeX formatter in WebAssembly                                 | [fmt](https://docs.texfolia.com/developers/packages/fmt/)                                     |
| [`@texfolia/latex`](https://www.npmjs.com/package/@texfolia/latex)                                 | Shared core: Lezer parser, `texfolia.toml`, diagnostics format | [latex](https://docs.texfolia.com/developers/packages/latex/)                                 |
| [`@texfolia/codemirror-lang-latex`](https://www.npmjs.com/package/@texfolia/codemirror-lang-latex) | LaTeX and BibTeX for CodeMirror 6                              | [codemirror-lang-latex](https://docs.texfolia.com/developers/packages/codemirror-lang-latex/) |

Use the toolchain in [VS Code](apps/vscode/README.md) or [Zed](apps/zed/README.md).

Report a problem with one of them using the
[toolchain package issue form](https://github.com/texfolia/texfolia/issues/new?template=package.yml).

## Quick start

Requires [Bun](https://bun.sh) `1.4.5` and [Docker](https://www.docker.com) with Compose. No cloud accounts or credentials.

```sh
git clone https://github.com/texfolia/texfolia.git
cd texfolia
bun install
bun dev
```

`bun dev` creates local `.env` files from the examples, starts Postgres,
MinIO, and the compiler in Docker, applies the schema, and runs the
apps. Sign in at [localhost:3000](http://localhost:3000) using an email code
from Wrangler's local email output, create a project, and press Cmd/Ctrl+S to
save and compile.

| App                                 | Run on its own        | URL                                     |
| ----------------------------------- | --------------------- | --------------------------------------- |
| [Web app](apps/web/README.md)       | `bun run dev:web`     | [localhost:5173](http://localhost:5173) |
| [Docs site](apps/docs/README.md)    | `bun run dev:docs`    | [localhost:4322](http://localhost:4322) |
| [Compiler](apps/compiler/README.md) | `bun run infra:start` | `http://localhost:8080`                 |

Turbo runs workspace builds, tests, and type checks. Use `bun run test:unit` for
the parallel Bun unit suite, `bun run lint` for repository checks, and `bun fmt`
for JavaScript and configuration formatting. For optional integrations, see the
[web app configuration](apps/web/README.md#run-locally-for-free).

With the web app running locally, run `bun run playwright install chromium`
once, then `bun run test:e2e`. The [browser suite](e2e/web.ts) creates a fresh
test account and exercises sign-in, collaboration, compilation, and account
settings. Set `TEXFOLIA_E2E_URL` if the web app is running on a different local
port.

The suite also serves a local Workers AI catalog and model on port 8799 for the
agent checks. Start the web app with `CLOUDFLARE_API_URL=http://localhost:8799`
and any value for `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_AI_API_TOKEN`.

## System design

- **Browser:** a CodeMirror workspace, with workers for analysis, formatting, and spelling and an IndexedDB offline cache. The editor's wiring, spelling, themes and LaTeX libraries (analysis, tables, symbols, math, commands, keymaps) live in `#/lib/editor` (feature code is under `apps/web/src/lib`), and rich-text conversion in `#/lib/editor/rich-text`; custom UI SDK primitives live in `apps/web/src/primitives` and reusable components in `apps/web/src/components/ui`; source file contracts live in `#/lib/source-files` and R2 adapters in `#/server/storage`; the project aggregate (CRUD, file-tree nodes, paths, metadata, search, and owner/organization access) lives in `#/lib/projects`; the app's compile client (source deltas, the `/api/compile` handlers, build events, logs, and history) lives in `#/lib/compile`; Yjs collaboration (the room, protocol, browser cache, and drafts) lives in `#/lib/collaboration`; Git integrations (actions against a linked GitHub or GitLab remote, remote URL parsing, and the platform adapters) live in `#/lib/git`; Stripe billing (plans, checkout, the portal and webhooks, entitlements, and AI usage metering) lives in `#/lib/billing`.
- **Collaboration:** edits merge through Yjs in a Durable Object per project, then persist to R2.
- **Web app:** SolidJS 2 and UI SDK on Cloudflare Workers (`texfolia.com`). Serves the landing, templates, pricing, and policy pages alongside the authenticated workspace. PostgreSQL holds accounts, the file tree, and build records. Agent orchestration lives in `#/lib/agent`. The runtime selects tools based on project permissions and chat mode, executes tool calls, and returns their results to the model.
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

    Editor <-->|One authenticated WebSocket per tab: documents, presence, and project events| Collaboration["ProjectCollaboration Durable Object"]
    Collaboration <-->|Yjs snapshots and update journal| SQLite[("DO SQLite")]
    Collaboration -->|Persist merged text| R2[("Source R2 bucket")]
    Editor <-->|Projects, file changes, job status, and PDFs| App["TanStack Start product app"]
    App <-->|Read and write saved sources| R2
    App <-->|Accounts, file tree, source versions, and compile records| DB[("PostgreSQL")]
    App <-->|Optional social sign-in and billing| Services["OAuth providers and Stripe"]
    Collaboration <-->|Compile requests, and build and file events| Builds["ProjectBuilds Durable Object"]
    App <-->|Job status and PDFs| Builds
    Builds <-->|Sources in, artifacts out| Compiler["Go compiler with TeX Live"]
```

### How a compile becomes a PDF

```mermaid
sequenceDiagram
    participant B as Browser
    participant W as Product app
    participant C as Collaboration room
    participant P as Project coordinator
    participant T as Compiler
    participant R as Artifact storage

    B->>C: Open the project socket, after the app verifies access
    C->>P: Ask for the latest build and file versions
    P-->>B: Through the room: current revision and latest build
    B->>C: Save and compile, in one message
    C->>C: Save every unsaved document
    C->>P: Build the saved sources
    P->>P: Replace pending snapshot and debounce 300 ms
    P->>T: Cancel superseded run and wait for exit
    P->>T: Compile newest revision
    T-->>P: Stream PDF, then logs and artifacts
    P->>R: Stream each one to a new artifact generation
    P-->>W: Progressive PDF stream
    W-->>B: PDF bytes for the preview
    P-->>B: Through the room: saved build and small finished PDFs
    B->>W: Fetch job status or saved PDF
```

See the [contributing guide](.github/CONTRIBUTING.md) and the [compiler README](apps/compiler/README.md).

## Repository layout

```text
apps/
  compiler/            Compile service: Go, latexmk and TeX Live in one container image
  docs/                docs.texfolia.com: user guides and package docs (Next.js + Fumadocs)
  vscode/              VS Code extension and VSIX packaging
  web/                 TanStack Start app: landing, pricing, policies, auth, projects, and the compile endpoint
    src/components/ui/ Reusable UI components
    src/layouts/       Page composition and workspace arrangements
    src/server/        Backend application services
    src/data/          Server functions, queries, and mutations
    src/primitives/    Custom UI SDK behavior
    src/components/    Composite and public site UI
    src/lib/           Domain logic and shared utilities
  zed/                 Zed dev extension for the Texfolia language server
docs/                  Contributor docs: development, architecture, features, operations, records
packages/
  cli/                 The texfolia command: fmt and lint
  codemirror-lang-latex/ LaTeX and BibTeX language support for CodeMirror
  fmt/                 LaTeX formatter: the Rust formatter as WebAssembly
  latex/               Toolchain core: Lezer parser, texfolia.toml config, diagnostics format
  latex-prose/         LaTeX prose extraction with source ranges, word counts
  lint/                LaTeX linter with safe and unsafe fixes
  synctex/             SyncTeX reader for forward and inverse search
  tsconfig/            TypeScript settings every workspace extends
```

## Contributing

Texfolia is still in development and isn't accepting contributions yet. See
[CONTRIBUTING.md](.github/CONTRIBUTING.md), [SECURITY.md](.github/SECURITY.md) to report a
vulnerability, and [ACKNOWLEDGEMENTS.md](ACKNOWLEDGEMENTS.md) for the projects Texfolia builds on.

## License

Texfolia is licensed under the [MIT License](LICENSE).
