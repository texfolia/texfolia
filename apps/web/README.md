# Texfolia Web (SvelteKit)

## Run locally for free

From a fresh checkout at the repository root, start the local Docker services (Postgres, MinIO object storage, and the local TeX Live compiler) and launch the web app:

```sh
bun install
bun run dev:web
```

`bun run dev:web` (or `bun run dev`) copies `.env.example` if needed, starts Docker Compose (`bun run infra:start`), applies the Postgres schema (`bun run db:push`), and starts `apps/web` on [http://localhost:5173](http://localhost:5173/).

No paid services or hosted credentials are required locally:

- **Email OTP:** Set `ORIGIN` to the exact URL you open in the browser. Wrangler preview writes sign-in messages to `.cloudflare/.wrangler/tmp/email` inside this app.
- **Storage and builds:** MinIO and the local Go TeX Live compiler run in Docker via `compose.yaml`.
- **Collaboration:** after building, `bun run --cwd apps/web preview --port 5173` runs the web, collaboration, and Durable Streams Workers in one local Wrangler session. The web Worker connects to the collaboration Worker through a Durable Object binding and to the streams Worker through a service binding.
- **Agent:** configure `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_AI_API_TOKEN` for the Workers AI account catalog and REST inference. A Worker with an AI binding still needs catalog access. `CLOUDFLARE_API_URL` replaces the Cloudflare API base URL, which the browser suite uses to serve a local catalog and model. `AGENT_MARKUP_PERCENT` defaults to 20.
- **Git and Stripe:** Git supports HTTPS GitHub and GitLab remotes. Stripe billing tests use local Postgres and test doubles for Stripe API calls.

## Configure hosted object storage

Set `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `SOURCES_BUCKET`, and `ARTIFACTS_BUCKET` on each hosted Worker before deploying. Scope the R2 S3 credentials to that environment’s source and artifact buckets. The web Worker writes source objects and reads both buckets. The compiler also needs its own S3 access to read sources and write artifacts.

## Deploy collaboration

The SvelteKit Worker binds to `texfolia-web-collaboration` in production and `texfolia-web-staging-collaboration` in staging. The collaboration Worker's Wrangler configuration is `wrangler.collaboration.json`. Provision its R2 configuration above before publishing the web Worker that binds to it.

Agent replies use Durable Streams on `texfolia-web-streams` (`wrangler.streams.json`) and `texfolia-web-staging-streams` in staging. The web Worker reaches that Worker through the `DURABLE_STREAMS` service binding. PostgreSQL remains the source of truth for conversation history.

For a new environment, deploy the collaboration and streams Workers before deploying the web Worker. For an existing environment, first check whether the web Worker owns a `ProjectCollaboration` namespace. Transfer any existing namespace to the collaboration Worker using Cloudflare's phased deployment procedure so that saved live drafts carry over. The repository configuration describes the destination after the transfer. [Transfer a Durable Object class between Workers](https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/#transfer-a-durable-object-class-between-workers)

## Verify the app

From the repository root:

```sh
bun run typecheck
bun run --cwd apps/web test
bun run --cwd apps/web build
bun run test:unit
```
