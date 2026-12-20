# Texfolia Web (SvelteKit)

## Run locally for free

From a fresh checkout at the repository root, start the local Docker services (Postgres, MinIO object storage, and the local TeX Live compiler) and launch the web app:

```sh
bun install
bun run dev:web
```

`bun run dev:web` (and `bun run dev` / `bun run dev:svelte`) copies `.env.example` if needed, starts Docker Compose (`bun run infra:start`), applies the Postgres schema (`bun run db:push`), and starts `apps/web` on [http://localhost:5173](http://localhost:5173/).

No paid services or hosted credentials are required locally:

- **Email OTP:** six-digit sign-in codes print directly to the dev server terminal.
- **Storage and builds:** MinIO and the local Go TeX Live compiler run in Docker via `compose.yaml`.
- **Collaboration:** local sessions sync through `/api/collaboration/[projectId]` SSE; Cloudflare deployments automatically upgrade the exact same `CodeEditor` component to WebSocket against the `COLLABORATION` Durable Object binding.
- **Agent:** point `AI_BASE_URL` at any local OpenAI-compatible provider or fixture server (for example `http://127.0.0.1:11434/v1`), or configure `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_AI_GATEWAY_ID`, and `CLOUDFLARE_AI_API_TOKEN` for Cloudflare AI Gateway.
- **Git and Stripe:** `isomorphic-git` runs against any local HTTP Git remote, and Stripe webhook/seat/prepaid/auto-refill tests run against local Postgres with injected Stripe test doubles at the external boundary.

## Verify the app

From the repository root:

```sh
bun run typecheck
bun run --cwd apps/web test
bun run --cwd apps/web build
bun run test:unit
```
