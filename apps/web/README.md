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
- **Agent:** point `AI_BASE_URL` at any local OpenAI-compatible provider or fixture server (for example `http://127.0.0.1:11434/v1`), or configure `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_AI_GATEWAY_ID`, and `CLOUDFLARE_AI_API_TOKEN` for Cloudflare AI Gateway.
- **Git and Stripe:** Git supports HTTPS GitHub and GitLab remotes. Stripe billing tests use local Postgres and test doubles for Stripe API calls.

## Verify the app

From the repository root:

```sh
bun run typecheck
bun run --cwd apps/web test
bun run --cwd apps/web build
bun run test:unit
```
