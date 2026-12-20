# Texfolia

- Verify with `bun run lint`, `bun run typecheck`, and `bun run test:unit`.
- `apps/web` is a SvelteKit 3 + Svelte 5 app targeting Cloudflare Workers (`@sveltejs/adapter-cloudflare`) with `@ui-sdk/svelte`, Tailwind CSS v4, Drizzle (`pg` + Hyperdrive), Better Auth, and `mdsvex`.
- In `apps/web/src`, put reusable UI components in `lib/components/ui/` (with matching `.svelte` and `.module.css` files), brand asset wrappers in `lib/components/icons/`, site and editor components in `lib/components/`, server-only code (database schema, auth, billing, compile, git, collaboration, projects) in `lib/server/`, request hooks in `hooks.server.ts`, global theme tokens in `routes/layout.css`, pages and form actions in `routes/**/+page.{svelte,server.ts}`, and HTTP endpoints in `routes/api/**/+server.ts`.
- Keep reusable defaults in CSS modules (`@layer components`). Prefer Tailwind for composite UI and local overrides. Consult the installed UI SDK docs before composing or extending a primitive.
- Run locally for free with Docker Compose via `bun run dev:web` (or `bun run dev`).
