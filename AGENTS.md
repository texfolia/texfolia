# Texfolia

- Never hide features or change app behavior because environment variables are missing. Report configuration errors when the affected operation runs.
- Verify with `bun run lint`, `bun run typecheck`, and `bun run test`.
- `apps/web` is a React 19 + TanStack Start app on Cloudflare Workers (`@cloudflare/vite-plugin`, `cf`, and `cloudflare.config.ts`) with `@ui-sdk/react`, Tailwind CSS v4, Drizzle (`pg` + Hyperdrive), and Better Auth. One Worker, `src/server.ts`, serves the app and exports the Durable Objects and the hourly job.
- In `apps/web/src`, put reusable UI components in `lib/components/ui/` (`<name>.tsx` with a matching `.module.css`), brand asset wrappers in `lib/components/icons/`, site and editor components in `lib/components/`, server functions and their query options in `lib/**/*.functions.ts`, server-only code (database schema, auth, billing, compile, git, collaboration, projects) in `lib/server/`, request middleware in `start.ts`, global theme tokens in `styles.css`, and pages and HTTP endpoints in `routes/`.
- A server function checks its input and permissions, then calls an operation in `lib/server/`. The agent's tools and the MCP server call the same operations.
- Every price, plan allowance, usage rate and markup is in `apps/web/src/lib/billing/pricing.ts`, never in an environment variable. The docs repeat the amounts in `billing.md` and `ai-assistant.md`, so change them together.
- Keep reusable defaults in CSS modules (`@layer components`). Prefer Tailwind for composite UI and local overrides. Consult the installed UI SDK docs before composing or extending a primitive.
- Follow the README quick start for environment, Docker Compose and database setup. Then use `bun dev` for every app, or `bun turbo run web`, `docs` or `compiler` for one.
