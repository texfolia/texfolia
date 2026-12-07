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
src/lib/<feature>/  Features: ai, auth, billing, builds, collaboration, editor, git, projects, ...
src/lib/            Helpers shared across features (lazy, map-limit, etag, head, ...)
src/components/     App chrome shared by many route trees: header, footer, page, dialogs
src/hooks/          Generic hooks shared by more than one route tree
test/               Browser and integration suites
scripts/            Asset copying, route generation and billing setup
```

### Where code goes

- **Route-specific UI and hooks** live next to their route, in
  `routes/<route>/-components/` and `routes/<route>/-hooks/`. The `-` prefix
  keeps them out of the route tree. When a second route tree needs a file,
  move it to the feature it belongs to, or to `src/components/` or `src/hooks/`
  if it belongs to none.
- **shadcn primitives** live in the private
  [`@texfolia/ui`](../../packages/ui/README.md) package and are imported as
  `@texfolia/ui/components/<name>`. They stay as generated so that `shadcn add`
  can update them; run it here and the CLI puts primitives in `packages/ui` and
  blocks in `src/components`. Product UI, including compositions such as the
  assistant's `ModelSelector` and `Tool`, stays in the app.
- **`src/lib/<feature>/`** owns everything a feature shares between routes:
  server setup, server functions, browser clients, stores, providers, the UI
  more than one route uses, and the tests beside them. `lib/auth/` holds Better
  Auth, its client, session helpers, the sign-in page and CAPTCHA;
  `lib/settings/` holds the settings UI and its provider. Route entry points
  stay in `src/routes/`. A helper used by one feature lives in that feature's
  folder; only code shared across features sits at the `src/lib/` root.
- **Hooks** earn a file when they are reused or wrap a real subscription,
  worker, or imperative API. Otherwise write the code in the component. Read
  server data with TanStack Query (`useQuery`) or a TanStack DB collection
  rather than fetching in an effect and calling `setState`. Subscribe to
  external stores with `useSyncExternalStore`. The workspace's
  `QueryClientProvider` is `WorkspaceQueries`, kept out of the root route.
- **`packages/*`** is only for code with a real boundary: more than one
  consumer (another workspace, the Rust crates or the compiler), a published
  API, or its own runtime or build target. Code only this app uses stays here,
  including the editor's LaTeX libraries (analysis, tables, symbols, math,
  commands, keymaps) in `lib/editor/` and rich-text conversion in
  `lib/rich-text/`.

## Documentation

The user guides and package references live in the [standalone docs app](../docs/README.md).
