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
apps. Sign in at [localhost:5173](http://localhost:5173) using an email code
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

### Browser tests

The [browser tests](e2e) run the production build against the local services.
Run `bun run playwright install chromium` once, then:

```sh
bun run dev:setup
bun run build --filter=web
bun run test:e2e
```

Playwright starts the app on port 3000 with the development defaults, whatever
your `.env` holds. Each test creates its own account. To run one test, pass part
of its name, such as `bun run test:e2e -g "view link"`. A failed test leaves a
trace in `test-results`.

The agent test serves a stand-in for the Workers AI catalog and model on port
8799 and makes no requests to Cloudflare.

## System design

- **Web app:** SvelteKit and UI SDK on Cloudflare Workers (`texfolia.com`). It serves the public pages and the workspace. The workspace reads and changes projects through SvelteKit remote functions in `apps/web/src/lib/**/*.remote.ts`, which call the operations in `src/lib/server`. The agent and the MCP server call the same operations.
- **Editor:** CodeMirror in `src/lib/editor`, with Web Workers for LaTeX linting and formatting.
- **Collaboration:** each open file is a Yjs document in a `ProjectCollaboration` Durable Object, which holds the live draft. Saving, compiling, and Git first store the draft as a revision.
- **Storage:** PostgreSQL holds accounts, the file tree, build records, conversations, and billing. R2 holds file revisions and compiled PDFs. Local development uses MinIO.
- **Agent:** Workers AI models with TanStack AI. A Durable Streams Worker keeps a log of each run, so a reloaded page rejoins it.
- **Compiler:** a Go service in a container image that runs latexmk with TeX Live for pdfLaTeX, XeLaTeX or LuaLaTeX, as each project chooses. It runs several compiles at once, each in a slot that keeps one project's sources and cache and runs TeX as its own account.

```mermaid
flowchart TD
    Browser["CodeMirror workspace"]
    App["SvelteKit Worker"]
    Room["ProjectCollaboration Durable Object"]
    Streams["Durable Streams Worker"]
    DB[("PostgreSQL")]
    R2[("R2 sources and PDFs")]
    Compiler["Go compiler with TeX Live"]
    AI["Workers AI"]

    Browser <-->|Remote functions, files, and agent events| App
    Browser <-->|One WebSocket per open file| Room
    App <-->|Read drafts and send saved changes| Room
    App <-->|Run logs| Streams
    App <--> DB
    App <--> R2
    Room -->|Load the first revision| R2
    App -->|Compile a saved revision| Compiler
    Compiler <-->|Sources in, PDF out| R2
    App <--> AI
```

See the [contributing guide](.github/CONTRIBUTING.md) and the [compiler README](apps/compiler/README.md).

## Repository layout

```text
apps/
  compiler/            Compile service: Go, latexmk and TeX Live in one container image
  docs/                docs.texfolia.com: user guides and package docs (Next.js + Fumadocs)
  vscode/              VS Code extension and VSIX packaging
  web/                 SvelteKit app: public pages, auth, and the project workspace
    src/routes/        Pages, form actions, and HTTP endpoints
    src/lib/components/ Site, workspace, and reusable UI components
    src/lib/projects/  Workspace state and project remote functions
    src/lib/editor/    CodeMirror, LaTeX analysis, themes, and visual editing
    src/lib/server/    Database, auth, billing, compile, Git, agent, and collaboration
  zed/                 Zed dev extension for the Texfolia language server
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
