# Texfolia Web

## Run locally for free

From a fresh checkout at the repository root, start the local Docker services (Postgres, MinIO object storage, and the local TeX Live compiler) and launch the web app:

```sh
bun install
cp -n apps/web/.env.example apps/web/.env
docker compose up --wait
bun run db:push
bun turbo run web
```

After setup, `bun turbo run web` starts the Docker services and the app on [localhost:5173](http://localhost:5173/).
Keep secrets in `apps/web/.env`. The compiler reads overrides from `apps/compiler/.env`.
Run `db:push` only for the local database when the schema changes.

No paid services or hosted credentials are required locally:

- **Worker:** one Worker, [src/server.ts](src/server.ts), serves the app, exports its Durable Objects and runs the hourly job. [cloudflare.config.ts](cloudflare.config.ts) holds its bindings. Vite runs all of it in the Workers runtime.
- **Email OTP:** Set `ORIGIN` to the exact URL you open in the browser. The local email binding writes sign-in messages to `.cloudflare/tmp/email` inside this app.
- **Storage and builds:** MinIO and the local Go TeX Live compiler run in Docker via `compose.yaml`.
- **Production build:** `bun run build --filter=web` runs `cf build`. For local preview, `bun turbo run preview --filter=web` builds the app in preview mode and runs it in the Workers runtime on port 3000. The browser tests use it.
- **Agent:** configure `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_AI_API_TOKEN` for the Workers AI account catalog and REST inference. A Worker with an AI binding still needs catalog access. Its prices, like every other, are in [`pricing.ts`](src/lib/billing/pricing.ts).
- **Source lookup:** Crossref, arXiv and Open Library need no account. `SEMANTIC_SCHOLAR_API_KEY` is optional and raises the limit of Semantic Scholar, which is shared by everyone without a key.
- **Git and Stripe:** Git supports HTTPS GitHub and GitLab remotes. Stripe billing tests use local Postgres and test doubles for Stripe API calls.

## Configure Stripe

Create four recurring prices in US dollars, with tax added on top, whose amounts match [`pricing.ts`](src/lib/billing/pricing.ts). Checkout refuses a price that doesn't match.

| Setting                       | Price            |
| ----------------------------- | ---------------- |
| `STRIPE_PRO_PRICE_ID`         | Pro, each month  |
| `STRIPE_PRO_ANNUAL_PRICE_ID`  | Pro, each year   |
| `STRIPE_TEAM_PRICE_ID`        | Team, each month |
| `STRIPE_TEAM_ANNUAL_PRICE_ID` | Team, each year  |

In the customer portal's settings, have cancellations take effect at the end of the billing period, and turn off changes of plan and quantity. Settings → Billing changes the interval and the seats, which the portal would do without its rules.

## Configure hosted object storage

Set `S3_ENDPOINT`, `S3_REGION`, `S3_FORCE_PATH_STYLE`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `SOURCES_BUCKET` and `ARTIFACTS_BUCKET` on the Worker and on the compiler. For Cloudflare R2, the endpoint is `https://<account-id>.r2.cloudflarestorage.com`, the region is `auto`, and path-style URLs are off. Scope the credentials to that environment's two buckets.

## Deploy

`bun run deploy --filter=web` from the repository root builds and deploys `texfolia-web`. Staging is `texfolia-web-staging`.

| Durable Object         | Job                                                         |
| ---------------------- | ----------------------------------------------------------- |
| `ProjectCollaboration` | A live document, one object per open file                   |
| `AgentRuns`            | Agent runs, one object per conversation                     |
| `StreamObject`         | The Durable Streams that carry agent replies to the browser |

Every hour the Worker settles usage billing, fails builds that were lost, and deletes files that nothing refers to. PostgreSQL holds the conversation history, and a reply's stream expires after a day.

### Encrypt the tokens of connected accounts

The access and refresh tokens of GitHub, GitLab, Google and Microsoft are encrypted with `BETTER_AUTH_SECRET`. A database that has accounts from before that needs one run, right after the Worker that encrypts them is deployed:

```sh
DATABASE_URL=… BETTER_AUTH_SECRET=… bun run db:encrypt-tokens
```

Until it has run, people who connected GitLab can't sync. It can run again safely, and stops if the secret is the wrong one.

## Verify the app

From the repository root:

```sh
bun run typecheck --filter=web
bun run test --filter=web
bun run build --filter=web
```
