# Local development

Texfolia runs fully locally. Docker Compose runs Postgres, MinIO, Mailpit, and
the compiler, and Vite runs the Worker with Wrangler's local bindings (Durable
Objects, R2, queues, Hyperdrive). Production uses Cloudflare Workers, R2, and
Neon through Hyperdrive with the same code; only configuration differs.

Install [Bun](https://bun.sh) `1.4.5` and [Docker](https://www.docker.com) with Compose, and start Docker. No cloud account or production credential is needed.

To install the pinned Bun version with npm, run `npm install -g bun@1.4.5`.

```sh
git clone https://github.com/texfolia/texfolia.git
cd texfolia
bun install
bun dev
```

`bun dev` copies `apps/web/.env.example` and `packages/db/.env.example` to
`.env` when they are missing, starts the Compose services and waits for them,
applies the schema with `db:push`, then starts the web and docs apps through
Turbo. The first run pulls `texlive/texlive:latest-medium` and builds the Go
compiler image, which takes a few minutes.

| Service       | URL                                     |
| ------------- | --------------------------------------- |
| Product app   | [localhost:3000](http://localhost:3000) |
| Documentation | [localhost:4322](http://localhost:4322) |
| Mailpit       | [localhost:8025](http://localhost:8025) |
| MinIO console | [localhost:9001](http://localhost:9001) |
| Compiler      | `http://localhost:8080`                 |

Open [localhost:3000](http://localhost:3000), continue with email, and read the
sign-in code in [Mailpit](http://localhost:8025). Every email the app sends
locally (sign-in codes, verification, invitations, sharing, account deletion)
goes there.

Press Ctrl+C to stop the apps. `bun run infra:stop` stops the Compose
services; Postgres and MinIO data persist in their volumes. Run one app with
`bun run dev:web` or `bun run dev:docs`. To rebuild the compiler image after
changing compiler code, run `docker compose up --build --wait compiler`.

## Local defaults

The env examples match the Compose services, so they work unchanged:

- **Sign-in:** `BETTER_AUTH_SECRET` is a public local value that the app
  refuses off localhost. Turnstile uses Cloudflare's test keys, which always
  pass and which the server accepts only on localhost. Email codes work without
  OAuth. To try an OAuth provider, set its client ID and secret, with the
  callback URL `http://localhost:3000/api/auth/callback/<provider>`.
  `bun dev` refuses to start while a sign-in setting is missing and names it
  (`apps/web/src/lib/auth/auth-env.ts`).
- **Database:** local Postgres on `localhost:5432`. The web app reads
  `env.HYPERDRIVE.connectionString` in every environment; locally that is
  `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE`.
- **Storage and compiler:** MinIO serves the same S3 API as R2, and Compose
  creates both buckets. The compiler reads sources from it and writes PDFs back.
- **Email:** `MAILPIT_URL` in the local `apps/web/wrangler.jsonc` sends every
  email through Mailpit's HTTP API instead of the `EMAIL` binding. Production
  doesn't set it.
- **Optional integrations:** Stripe (checkout and the billing portal), the
  managed assistant, and Git providers stay off until you add their
  credentials. Everything else works without them.

If you customize the compiler token or bucket names, set them in
`apps/compiler/.env` and `apps/web/.env`.

Local database, storage, compiler, and engine URLs must use `localhost`,
`127.0.0.1`, or `[::1]`. Startup rejects cloud URLs and `CLOUDFLARE_ENV`
overrides, and Vite disables remote bindings. `db:push` and `auth:schema` also
require a local database. Never put production database URLs or secrets in
local environment files.

## Upgrade a local Postgres 18 database

Compose uses PostgreSQL 19 Alpine with the existing `pgdata` volume.
PostgreSQL 19 needs its own data directory. Dump the database while the
PostgreSQL 18 container is still running.

```sh
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > texfolia-pg18.dump
```

After the dump succeeds, stop the local services. Move the stopped 18 cluster
aside inside the volume so the 19 image can initialize its own directory.

```sh
bun run infra:stop
docker compose run --rm --no-deps --entrypoint sh db \
  -ec 'cd /var/lib/postgresql/18 && test ! -e docker.pg18 && mv docker docker.pg18'
bun run infra:start
docker compose exec -T db pg_restore --exit-on-error --single-transaction --no-owner --no-acl -U postgres -d postgres < texfolia-pg18.dump
bun run db:push
```

The original cluster stays in `pgdata` at `18/docker.pg18`.

## Try billing with Stripe

Billing is optional locally. To test checkout, set a Stripe sandbox
`STRIPE_SECRET_KEY` in `apps/web/.env`, then run
`bun run --cwd apps/web billing:setup` to create or reuse the $15 Pro and
$20/user Team monthly prices and copy its price IDs into
`STRIPE_PRO_PRICE_ID` and `STRIPE_TEAM_PRICE_ID`.

Install the [Stripe CLI](https://docs.stripe.com/stripe-cli) and log it into
the same sandbox as the app's Stripe API key. In a separate terminal, run:

```sh
stripe login
stripe listen --forward-to localhost:3000/api/auth/stripe/webhook
```

The listener forwards events to `localhost:3000/api/auth/stripe/webhook`. Copy its signing secret into `STRIPE_WEBHOOK_SECRET` in `apps/web/.env`, then start or restart the app. Keep the listener running while testing subscriptions. Use the listener's signing secret for local forwarding, rather than a dashboard webhook endpoint's secret. This follows [Better Auth's local webhook setup](https://better-auth.com/docs/plugins/stripe#testing-webhooks-locally).

## Change the schema

`bun dev` applies the schema on every start with `db:push`. Run
`bun run db:push` yourself after changing the schema while the app runs.

## Inspect local state

Inspect Durable Objects, R2, and queues in
[Local Explorer](http://localhost:3000/cdn-cgi/local/explorer).
See the [database guide](../../packages/db/README.md) for standalone schema operations
and integration checks. For deployed environments, follow
[Set up Neon and Hyperdrive](../operations/database-deployment.md).

## Compile your first PDF

1. Open [localhost:3000](http://localhost:3000) and sign in.
2. Create a project and paste the example below into `main.tex`.
3. Press Cmd/Ctrl+S or select **File → Save & compile**, then open the PDF under `out` in Files.

```latex
\documentclass{article}
\begin{document}
Hello from Texfolia!
\end{document}
```
