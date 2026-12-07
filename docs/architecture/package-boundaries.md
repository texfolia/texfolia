# Package boundaries

What belongs in a workspace package and what is part of the web app. Audited
for NAT-582 (December 2026).

## The rule

Code lives in `apps/web` by default. It earns a package in `packages/` only
when it has a real boundary:

- **More than one consumer**: another workspace, the Rust crates, or the Go
  compiler reads it.
- **A public API**: it is published to npm, or is about to be.
- **Its own runtime or build target**: it runs or is built somewhere the web
  app is not, such as several JavaScript runtimes, WebAssembly, or a
  migrations tool.

Organizing folders is not a boundary. Inside the web app:

- **`src/features/<feature>/`** owns a feature that spans routes: its server
  setup, server functions, client, and the UI it shares between routes.
  `features/auth/` is the first.
- **`routes/<route>/-components/` and `-hooks/`** hold UI that only one route
  tree uses. It stays beside the route rather than in a feature folder.
- **`src/lib/`** keeps the feature folders that have not moved to
  `src/features/` yet, and small helpers shared across features.

## Packages

| Package                               | Consumers                                                      | Recommendation | Why                                                                                                      |
| ------------------------------------- | -------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------- |
| `@texfolia/tsconfig`                  | Every TypeScript workspace                                     | Keep           | Shared compiler settings for 20 workspaces.                                                              |
| `texfolia` (`packages/cli`)           | npm users, `packages/vscode`                                   | Keep           | Published native CLI.                                                                                    |
| `@texfolia/latex`                     | web, lint, codemirror-lang-latex, latex-analysis, Rust core    | Keep           | Published. The Rust core tests against its config fixtures and diagnostic schema.                        |
| `@texfolia/fmt`                       | web, latex                                                     | Keep           | Published. WebAssembly build of tex-fmt.                                                                 |
| `@texfolia/lint`                      | web, templates, latex-analysis                                 | Keep           | Published. WebAssembly build of the Rust linter.                                                         |
| `@texfolia/codemirror-lang-latex`     | web, latex-math, latex-analysis                                | Keep           | Published. Lezer grammar build.                                                                          |
| `@texfolia/latex-prose`               | web, latex-analysis, latex-commands, latex-math, latex-symbols | Keep           | Five consumers; has a changeset for publishing.                                                          |
| `@texfolia/synctex`                   | web                                                            | Keep           | Runtime-agnostic reader tested in browsers, Node, Bun, Deno and Workers; has a changeset for publishing. |
| `@texfolia/templates`                 | web, Rust CLI (`texfolia init` embeds the starters)            | Keep           | Two consumers in two languages.                                                                          |
| `@texfolia/contracts`                 | web, templates, Go compiler (path policy fixture)              | Keep           | Shared contracts across the web app, the compiler and the templates.                                     |
| `@texfolia/db`                        | web; root `db:*` scripts                                       | Keep           | Own build target: drizzle-kit migrations, the generated Better Auth schema, and the deploy runbook.      |
| `@texfolia/ui`                        | web                                                            | Keep           | The shadcn CLI writes here, and primitives stay as generated. Keeps generated code apart from app code.  |
| `@texfolia/latex-analysis`            | web only                                                       | Open question  | Private, one consumer. Exports the analysis worker's logic; 973 lines.                                   |
| `@texfolia/rich-text`                 | web only                                                       | Open question  | Private, one consumer. LaTeX and Markdown to ProseMirror and back; 2,078 lines.                          |
| `@texfolia/latex-table`               | web only                                                       | Open question  | Private, one consumer. Table and float snippets and commands; 1,045 lines.                               |
| `@texfolia/codemirror-keymaps`        | web only                                                       | Open question  | Private, one consumer. Vim and Emacs keymaps for CodeMirror; 213 lines.                                  |
| `@texfolia/latex-math`                | web only                                                       | Move into web  | Private, one consumer, 282 lines, no API anyone else needs.                                              |
| `@texfolia/latex-symbols`             | web only                                                       | Move into web  | Private, one consumer, a catalog and 97 lines of commands.                                               |
| `@texfolia/latex-commands`            | web only                                                       | Move into web  | Private, one consumer (one file imports it), 148 lines.                                                  |
| `texfolia-vscode` (`packages/vscode`) | VS Code Marketplace                                            | Keep           | Separate build and release (VSIX).                                                                       |

The seven single-consumer packages were extracted from the web app in NAT-530
to separate concerns before v1. By the rule above, a private package with one
consumer and no separate runtime belongs in the app. The ones marked "Open
question" have a self-contained API that may be worth publishing; the rest do
not.

## Web app features

Each folder in `apps/web/src/lib/` is app-only: one consumer, the same Worker.
None should become a package.

| Feature                                                                                                                                                                                                      | Recommendation                                | Why                                                                                                              |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| auth                                                                                                                                                                                                         | Moved to `features/auth/`                     | Better Auth server and client, session helpers, sign-in page, Turnstile, and request principal. Done in NAT-582. |
| ai, audit, billing, builds, collaboration, comments, compile, editor, email, git, mcp, mentions, notifications, organizations, projects, references, rich-text, settings, sharing, shortcuts, storage, theme | Move to `src/features/<name>/`                | Each is used by more than one route tree, the Worker entry, or another feature.                                  |
| pdf, workspace                                                                                                                                                                                               | Colocate with `routes/project/$projectId/`    | Only the project route and its providers use them.                                                               |
| `components/settings/`, `components/rich-text/`                                                                                                                                                              | Move with the settings and rich-text features | Feature UI shared between routes.                                                                                |

## The auth feature

`apps/web/src/features/auth/` owns web sign-in:

- `auth.ts` creates Better Auth for each request (server only), with
  `auth-env.ts` for its settings and `auth.functions.ts` for the session server
  functions.
- `auth-client.ts` is the browser client, and `app-session.ts` the root route's
  cached user.
- `sign-in-page.tsx`, `sign-in-search.ts`, `auth-shell.tsx`,
  `turnstile-field.tsx`, `use-captcha.ts` and `captcha-action.ts` make up the
  sign-in UI and the CAPTCHA shared with account settings.
- `request-principal.server.ts` resolves who is asking for a project resource:
  a session, or a share link's cookie.

`routes/login.tsx` and `routes/api/auth/$.ts` stay in the route tree as entry
points. The organization plugin stays in `lib/organizations/` and the Stripe
plugin in `lib/billing/`, because they carry those features' rules.
