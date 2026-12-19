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
for optional Stripe, OAuth, and agent settings.

Declare settings in [env.ts](env.ts) and document them in the example file.
Import server settings from `~/server-env`. Vite resolves that import to Solid's
server-only environment module. Bun scripts and standalone test Workers use
the process environment. Keep Cloudflare service bindings on the Worker
environment. Only intentionally public `VITE_` values belong in the client map.
Run the web build to regenerate [solid-env.d.ts](solid-env.d.ts).

## Subscription checkout

Enable Stripe Tax in each Stripe account used for checkout, including the
sandbox. Configure Pro and Team prices with exclusive tax behavior and the
corresponding [product tax codes](src/server/billing/stripe.ts). Checkout requires
a billing address and offers tax ID collection for both plans.

## Prepaid usage

Usage is billed against prepaid credit. Each plan includes an allowance per
billing period, and usage past it draws on the credit balance. Plans live in
[`src/lib/billing/plans.ts`](src/lib/billing/plans.ts) as `plans`,
the same objects the Better Auth Stripe plugin takes (`createBillingPlugin` adds
their Stripe price IDs). Each plan's `limits` holds its file, collaborator, and
compile limits, and `limits.included` its `storageGbMonths`, `compileHours`,
and `aiTokens` per period.

| Constant      | What it sets                                                           |
| ------------- | ---------------------------------------------------------------------- |
| `usagePrices` | Storage per GB-month and compile per hour, in USD, charged at cost     |
| `aiMarkup`    | What AI costs: the AI Gateway's logged cost for the request times this |

A request that crosses the included token limit pays a proportionate share of
its cost for the overage.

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
- `src/content/` contains MDX documents, including the privacy policy and terms.
- `~/` resolves to `src/` in the web app, including scripts and tests.
- `src/primitives/` contains custom behavior built with UI SDK's `definePrimitive`.
  Consult the installed SDK docs and use its Solid parts for standard interactions.
  Keep small primitives in a single file and group complex primitives in a folder.
- `src/components/ui/` contains reusable Solid components. Pair each component's
  `.tsx` with a plain `.module.css` for default styles. Use a local Tailwind utility when
  a caller needs an override such as a full-width button.
  For page navigation, place `Sidebar` and `SidebarInset` inside a labeled
  `SidebarProvider`. Compose the navigation with `SidebarHeader`, `SidebarContent`,
  and `SidebarFooter`. Put `SidebarTrigger` in the page header to open the
  mobile drawer. Projects and Settings provide examples of both layout variants.
- Pages in `src/routes/` compose their own content, header, and footer.
  Group composite components under `src/components/` and keep domain logic in `src/lib/`. Prefer Tailwind for the composition and keep reusable UI defaults in CSS modules.
  Use `projects/` for the project list, `project/` for the open project, and
  `settings/` for account settings.
  Keep CSS modules and tests beside the code they support.
  Apply a class to the SDK part and use its documented slots and state attributes
  for descendants.
  `src/App.css` defines the theme and loads the SDK base styles.
- `src/components/` holds the public header, footer, and landing-page components.
  The public navigation and its styles live in `src/components/ui/`.
- `src/lib/editor/themes/` supplies the shared palette for Projects,
  Settings and the editor. Marketing pages and sign-in use a fixed palette. Add presets in `theme-catalog.ts`. The
  `ThemeProvider` follows the system or the saved account selection.
  Preferences and the editor use the same `ThemeSetting` picker. Custom
  palettes use six-digit hex colors and require at least 4.5∶1 contrast
  for text, commands and accents against the chosen background.
- `src/layouts/` composes project, settings, and public document pages.
- `src/server/` contains backend application services, Worker runtime, and Durable Objects.
- `src/data/` has flat modules for server functions, queries, and mutations, such as `files.ts`.
- `src/components/icons/` wraps the SVG brand assets used by the site.
- `src/lib/` also contains shared infrastructure and utilities such as auth, source-file contracts, and email.
- `test/` contains feature and integration suites. The remaining React fixtures
  build with `vite.legacy.config.ts` into `dist-legacy/` during the migration.

## Documentation

The user guides and package references live in the [standalone docs app](../docs/README.md).
