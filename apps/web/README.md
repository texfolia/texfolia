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
src/features/       Features that own their server code, client and shared UI: auth
src/lib/            Features not yet moved: ai, billing, builds, collaboration, editor, git, projects, ...
src/components/     Product UI shared by more than one route tree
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
- **shadcn primitives** live in the private
  [`@texfolia/ui`](../../packages/ui/README.md) package and are imported as
  `@texfolia/ui/components/<name>`. They stay as generated so that `shadcn add`
  can update them; run it here and the CLI puts primitives in `packages/ui` and
  blocks in `src/components`. Product UI, including compositions such as the
  assistant's `ModelSelector` and `Tool`, stays in the app.
  `hooks/use-highlighted-code.ts` and `lib/highlighter.tsx` serve app code and
  stay here.
- **`src/features/<feature>/`** owns a feature used across routes: its server
  setup, server functions, client, and the UI more than one route shares.
  `features/auth/` is the model. Route entry points stay in `src/routes/`.
  [Package boundaries](../../docs/architecture/package-boundaries.md) lists
  what moves next and what stays a package.
- **`src/lib/<feature>/`** holds the features that have not moved yet: domain
  logic, server functions, and stores, not their React views. A utility with one feature as its only consumer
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

## Documentation

The user guides and package references live in the [standalone docs app](../docs/README.md).

## More

- Each feature folder in `src/lib` has its own README.
