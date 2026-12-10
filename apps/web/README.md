# Web app

The Texfolia web application at `texfolia.com`: landing, pricing, and policy
pages alongside accounts, projects, the CodeMirror editor, real-time
collaboration, builds, billing, and the built-in AI agent. TanStack Start + React on
Cloudflare Workers, with PostgreSQL through Hyperdrive and project sources in
R2.

## Develop

From the repository root, after [first-time setup](../../README.md#quick-start):

```sh
bun run dev:web   # local services, the schema, and this app at localhost:3000
bun run dev       # the same, plus the docs app
```

Settings live in `apps/web/.env`, which `bun dev` copies from `.env.example`
with working local defaults. Local email goes to Mailpit at
[localhost:8025](http://localhost:8025). The
[local development guide](../../docs/development/local-development.md) covers
the optional Stripe, OAuth and assistant credentials.

## Prepaid usage configuration

Set `PREPAID_USAGE_PRICING` to a JSON object after setting plan allowances and
verifying costs against the compiler, storage, and AI provider bills. An empty
value keeps the existing billing flow.

| JSON path                               | Fields                                                                                    |
| --------------------------------------- | ----------------------------------------------------------------------------------------- |
| `plans.free`, `plans.pro`, `plans.team` | `storageGbMonths`, `compileHours`, and `aiTokens` per billing period                      |
| `storage`                               | `costPerGbMonthUsd` and `markupBps`                                                       |
| `compile`                               | `costPerHourUsd` and `markupBps`                                                          |
| `ai`                                    | `markupBps`, `routingFeeBps`, and optional `modelRoutingFeeBps` keyed by catalog model ID |

A markup of 10,000 basis points multiplies cost by one. Specify the routing fee
as extra basis points over the cost in the AI request log. Match the fee to the
route actually used, and use a model override when its fee differs. A request
that crosses the included token limit uses a proportionate share of its actual
routed cost for the overage.

Free allowances reset at the start of each UTC calendar month. Paid allowances
use the Stripe subscription period. Storage measures saved project source bytes
over time, including sources in the trash until deletion. One GB-month is one
billion bytes held for the full billing period. Compile keys bill the key
owner's personal account. Saved Team projects bill the organization for
members' builds and AI requests.

Subscribe the existing Stripe webhook to `payment_intent.succeeded`,
`payment_intent.payment_failed`, and `charge.refunded`. Manual top-ups use Stripe
Checkout. An owner can enable auto-refill after saving a card during a checkout.
The hourly scheduled job settles stored usage and checks refill thresholds. If a
refill leaves the credit balance below the threshold, another refill can run
after the balance rises above the threshold again or an owner updates the settings.

Run `bun run --cwd apps/web test:prepaid-billing` against local Postgres to
exercise checkout and signed webhooks using a local Stripe fixture.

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
src/routes/         Route files only: flat, dot-named pages, plus api/ and settings/
src/lib/<feature>/  Features: ai, auth, billing, builds, collaboration, editor, git, projects, ...
src/lib/            Helpers shared across features (lazy, map-limit, etag, head, ...)
src/components/     Components: app chrome, plus a folder per area (project, projects, settings, ...)
src/hooks/          Hooks: generic ones, plus hooks/project/ for the project workspace
test/               Browser and integration suites
scripts/            Asset copying, route generation and billing setup
```

### Where code goes

- **Routes** are files named with dots (`templates.$templateId.tsx` is
  `/templates/$templateId`). Only two groups of routes get a folder: `api/`
  for API endpoints (`api/pdf.$projectId.$jobId.ts`) and `settings/`, whose
  `route.tsx` is the layout its pages share. Nothing but route files lives
  in `src/routes/`; there are no `-components` folders. A page used by one
  route is written in its route file: TanStack Start splits
  each route's `component`, `errorComponent` and `notFoundComponent` into
  their own chunk, so it is not in every page's bundle. Code a route's
  `loader`, `beforeLoad` or `validateSearch` imports is in every page's
  bundle; load anything large there with `await import()`.
- **Components** that a page is made of live in `src/components/<area>/`, and
  their hooks in `src/hooks/`. When code is part of a feature rather than of
  one page, it goes in that feature's `src/lib/<feature>/` instead.
- **Server-side operations** have one implementation in
  `src/lib/<feature>/*.server.ts`, which checks access and validates input.
  Server functions (`*.functions.ts`), API routes, assistant tools and MCP
  tools are thin adapters that call it directly, never each other over HTTP.
  Project tools for the assistant and MCP are defined once in
  `lib/ai/tools.server.ts`.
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
