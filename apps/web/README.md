# Texfolia Web (SvelteKit)

## Run locally for free

From a fresh checkout at the repository root, start the local Docker services (Postgres, MinIO object storage, and the local TeX Live compiler) and launch the web app:

```sh
bun install
bun run dev:web
```

`bun run dev:web` (or `bun run dev`) copies `.env.example` if needed, starts Docker Compose (`bun run infra:start`), applies the Postgres schema (`bun run db:push`), and starts `apps/web` on [http://localhost:5173](http://localhost:5173/).

No paid services or hosted credentials are required locally:

- **Email OTP:** Miniflare writes sign-in messages to `.cloudflare/tmp/email` inside this app. Set `ORIGIN` to the exact URL you open in the browser.
- **Storage and builds:** MinIO and the local Go TeX Live compiler run in Docker via `compose.yaml`.
- **Collaboration:** the Cloudflare build uses WebSockets and a Durable Object per document. Use `bun run --cwd apps/web preview` after building to test collaboration locally.
- **Agent:** configure `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_AI_API_TOKEN` for the Workers AI account catalog and REST inference. A Worker with an AI binding still needs catalog access. Locally, `AI_BASE_URL` can direct inference to an OpenAI-compatible fixture that accepts the catalog's model IDs. `AGENT_MARKUP_PERCENT` defaults to 20.
- **Git and Stripe:** Git supports HTTPS GitHub and GitLab remotes. Stripe billing tests use local Postgres and test doubles for Stripe API calls.

## Configure hosted object storage

Set `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `SOURCES_BUCKET`, and `ARTIFACTS_BUCKET` on each hosted Worker before deploying. Scope the R2 S3 credentials to that environment’s source and artifact buckets. The web Worker writes source objects and reads both buckets. The compiler also needs its own S3 access to read sources and write artifacts.

## Verify the app

From the repository root:

```sh
bun run typecheck
bun run --cwd apps/web test
bun run --cwd apps/web build
bun run test:unit
```
