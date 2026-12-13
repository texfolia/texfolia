# Web app

The Texfolia web application at `texfolia.com`: landing, pricing, and policy
pages alongside accounts, projects, the CodeMirror editor, real-time
collaboration, builds, billing, and the built-in AI agent. SolidJS 2 and unstyled UI SDK components run on
Cloudflare Workers, with PostgreSQL through Hyperdrive and project sources in
R2.

## Develop

From the repository root, after [first-time setup](../../README.md#quick-start):

```sh
bun run dev:web   # local services, the schema, and this app at localhost:3000
bun run dev       # the same, plus the docs app
```

Settings live in `apps/web/.env`, which `bun dev` copies from `.env.example`
with working local defaults. See [`.env.example`](.env.example)
for optional Stripe, OAuth, and assistant settings.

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

Run web commands with `bun run --cwd apps/web <command>`. Use `dev` for Vite on
port 3000, `build` for a production Worker, and `typecheck` for the web sources.
Run `bun run test:e2e` from the repository root against the local Solid Worker.

## Layout

- `src/App.tsx`, `src/Document.tsx`, `src/middleware.ts`, `src/router.ts`, and
  `src/worker.ts` are the SolidJS 2.0 fullstack and Cloudflare Worker entry
  points.
- `src/routes/` contains the file-system pages and API routes.
- `src/components/` contains Solid UI components built on unstyled UI SDK
  controls and Dockview core.
- `src/lib/` contains server functions, queries, feature logic, and shared
  Worker services (database, storage, collaboration, and compiler).
- `test/` contains feature and integration suites. The remaining React fixtures
  build with `vite.legacy.config.ts` into `dist-legacy/` during the migration.

## Documentation

The user guides and package references live in the [standalone docs app](../docs/README.md).
