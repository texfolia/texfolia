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

## Documentation

The user and developer docs at [texfolia.com/docs](https://texfolia.com/docs)
are Markdown and MDX in `content/docs/`, rendered by
[Fumadocs](https://fumadocs.dev) under `/docs`. The site has two parts, shown
as sidebar tabs:

| Part       | URL                | Content                                                          | Source                     |
| ---------- | ------------------ | ---------------------------------------------------------------- | -------------------------- |
| Docs       | `/docs`            | How to use Texfolia, task by task                                | `content/docs/(guide)/`    |
| Developers | `/docs/developers` | Docs for the public packages, and later integrations such as MCP | `content/docs/developers/` |

Contributor docs (architecture, CI, operations) are not published. They live
in the repository's [`docs/`](../../docs/README.md) folder.

- **Docs** pages are for people using the app. Describe what they see and do:
  menus, settings, limits, and who can do what. Leave out file paths, tables,
  and internals; those belong in the contributor docs.
- **Developers** pages are for people building with Texfolia's packages. Each
  package has an overview with install and a quick start, guides where needed,
  and an API reference. Each package's README and `homepage` link here, so keep
  the URL `/docs/developers/packages/<name>`.

Pages take Fumadocs frontmatter (`title` and `description`). Each part's
`meta.json` sets its sidebar order; `"root": true` makes it a tab. The
`(guide)` folder name is a group, so its pages have no URL prefix. Link between
pages with site paths, such as `/docs/sharing#share-links`; `bun run check:repo`
verifies them, including heading fragments.

The code is `src/lib/docs` and `src/routes/docs`. Fumadocs' provider and
stylesheet (`src/docs.css`) load under `/docs` only. Search is `/api/search`,
and agents can read `/docs/llms.txt`, `/docs/llms-full.txt` and each page's
Markdown under `/docs/llms.mdx/`. The Worker redirects the old
`docs.texfolia.com` permanently to the same page under `/docs`.
`bun run build && bun run test:docs` checks all of it against the built Worker.

## More

- [Architecture](ARCHITECTURE.md): storage, collaboration, accounts, styling,
  deployment and verification.
- [Design](DESIGN.md) and [product](PRODUCT.md) notes.
- Each feature folder in `src/lib` has its own README.
