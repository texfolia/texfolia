# Web app

The Texfolia web application at `texfolia.com`: landing, pricing, and policy
pages alongside accounts, projects, the CodeMirror editor, real-time
collaboration, builds, billing, and the AI assistant. TanStack Start + React on
Cloudflare Workers, with PostgreSQL through Hyperdrive and project sources in
R2.

## Develop

From the repository root, after [first-time setup](../../README.md#quick-start):

```sh
bun run dev:web   # Postgres and this app at localhost:3000
bun run dev       # every app, including the compiler that builds PDFs
```

Secrets live in `apps/web/.env` (copied from `.env.example`). The
[local development guide](../../docs/development/local-development.md) covers
Stripe, Turnstile and OAuth credentials.

## Commands

Run with `bun run --cwd apps/web <command>`.

| Command           | What it does                                                   |
| ----------------- | -------------------------------------------------------------- |
| `dev`             | Copy LaTeX and dictionary assets, then start Vite on port 3000 |
| `build`           | Production build for Cloudflare Workers                        |
| `test`            | Unit tests with `bun test`                                     |
| `test:<suite>`    | Browser and database suites in `test/`, such as `test:login`   |
| `typecheck`       | `tsc --noEmit`                                                 |
| `generate-routes` | Rewrite `src/routeTree.gen.ts`                                 |
| `auth:schema`     | Regenerate the Better Auth tables in `packages/db`             |
| `billing:setup`   | Create or reuse the Stripe sandbox prices                      |
| `cf:typegen`      | Rewrite `worker-configuration.d.ts` after changing bindings    |

## Layout

```text
src/routes/         File-based routes and API endpoints
src/lib/            Features: ai, auth, billing, builds, collaboration, editor, git, projects, ...
src/components/     Product UI shared by more than one route tree
src/components/ui/  shadcn primitives only
src/components/editor/  Editor UI that takes its data as props
src/hooks/          Generic hooks shared by more than one route tree
src/providers/      React context providers and their stores
test/               Browser and integration suites
scripts/            Asset copying, route generation and billing setup
```

### Where code goes

- **Route-specific UI and hooks** live next to their route, in
  `routes/<route>/-components/` and `routes/<route>/-hooks/`. The `-` prefix
  keeps them out of the route tree. Move a file up to `src/components/` or
  `src/hooks/` only when a second route tree needs it.
- **`src/components/ui/`** holds shadcn primitives, kept as generated so that
  `shadcn add` can update them. Product UI goes elsewhere. Helpers that shadcn
  installs alongside them (`hooks/use-mobile.ts`,
  `hooks/use-highlighted-code.ts`, `lib/highlighter.tsx`) stay where shadcn
  puts them.
- **`src/components/editor/`** holds general editor UI: the file tree, code
  editor, PDF viewer, outline, diagnostics, status bar, table picker and their
  pieces. They take their data as props and report actions through
  callbacks, so they know nothing about projects, collaboration or LaTeX.
  Route wrappers, such as `project-file-tree.tsx` and `pdf-preview.tsx`,
  connect them to providers, services and `@texfolia/*` tooling.
  `boundaries.test.ts` fails when one of them, or a hook or helper it
  imports, reaches for `#/providers`, `#/routes`, other product components
  or `@texfolia/*`.
- **`src/lib/<feature>/`** holds a feature's domain logic, server functions, and
  stores, not its React views. A utility with one feature as its only consumer
  lives in that feature's folder; only code shared across features sits at the
  `src/lib/` root.
- **Hooks** earn a file when they are reused or wrap a real subscription,
  worker, or imperative API. Otherwise write the code in the component. Read
  server data with TanStack Query (`useQuery`) or a TanStack DB collection
  rather than fetching in an effect and calling `setState`. Subscribe to
  external stores with `useSyncExternalStore`. The workspace's
  `QueryClientProvider` is `WorkspaceQueries`, kept out of the root route.
- **`packages/*`** is only for code with a stable, mostly framework-agnostic
  API, and stays `"private": true` until it is published. Product code stays in
  this app, including the editor.

## More

- [Architecture](ARCHITECTURE.md): storage, collaboration, accounts, styling,
  deployment and verification.
- [Design](DESIGN.md) and [product](PRODUCT.md) notes.
- Each feature folder in `src/lib` has its own README.
