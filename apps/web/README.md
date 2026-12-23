# Texfolia Web (SvelteKit)

## Run locally for free

From a fresh checkout at the repository root, start the local Docker services (Postgres, MinIO object storage, and the local TeX Live compiler) and launch the web app:

```sh
bun install
bun run dev:web
```

`bun run dev:web` (or `bun run dev`) copies `.env.example` if needed, starts Docker Compose (`bun run infra:start`), applies the Postgres schema (`bun run db:push`), and starts `apps/web` on [http://localhost:5173](http://localhost:5173/).

No paid services or hosted credentials are required locally:

- **Workers:** the web Worker and the three internal ones ([collaboration](workers/collaboration), [runtime](workers/runtime) and [streams](workers/streams)) start together, each on its own port. Each has a `cloudflare.config.ts`, and [cloudflare.shared.ts](cloudflare.shared.ts) holds what they share.
- **Email OTP:** Set `ORIGIN` to the exact URL you open in the browser. The local email binding writes sign-in messages to `.svelte-kit/cloudflare/.wrangler/tmp/email` inside this app, or `.cloudflare/tmp/email` in the preview below.
- **Storage and builds:** MinIO and the local Go TeX Live compiler run in Docker via `compose.yaml`.
- **Production build:** `bunx turbo run preview --filter=web` builds and runs every Worker in the Workers runtime, with the web app on port 3000. The browser tests use it.
- **Agent:** configure `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_AI_API_TOKEN` for the Workers AI account catalog and REST inference. A Worker with an AI binding still needs catalog access. `AGENT_MARKUP_PERCENT` defaults to 20.
- **Git and Stripe:** Git supports HTTPS GitHub and GitLab remotes. Stripe billing tests use local Postgres and test doubles for Stripe API calls.

## Configure hosted object storage

Set `S3_ENDPOINT`, `S3_REGION`, `S3_FORCE_PATH_STYLE`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `SOURCES_BUCKET` and `ARTIFACTS_BUCKET` on the web, collaboration and runtime Workers and on the compiler. For Cloudflare R2, the endpoint is `https://<account-id>.r2.cloudflarestorage.com`, the region is `auto`, and path-style URLs are off. Scope the credentials to that environment's two buckets.

## Deploy

| Worker                       | Job                                                                       |
| ---------------------------- | ------------------------------------------------------------------------- |
| `texfolia-web`               | The app and its HTTP endpoints                                            |
| `texfolia-web-collaboration` | Live documents, one Durable Object per open file                          |
| `texfolia-web-runtime`       | Agent runs, one Durable Object per conversation, and hourly usage billing |
| `texfolia-web-streams`       | The Durable Streams that carry agent replies to the browser               |

Staging uses the same names with `texfolia-web-staging`. The internal Workers have no public address: the web Worker reaches them through Durable Object and service bindings.

`bun run deploy --filter=web` from the repository root deploys the internal Workers first, then the web Worker. PostgreSQL holds the conversation history, and a reply's stream expires after a day.

## Verify the app

From the repository root:

```sh
bun run typecheck
bun run --cwd apps/web test
bun run --cwd apps/web build
bun run test:unit
```
