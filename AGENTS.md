# Texfolia

- Verify with `bun run lint`, `bun run typecheck`, and `bun run test:unit`.
- In `apps/web/src`, UI lives in `components/<feature>/`, with reusable pieces in `components/ui/`; `"use server"` queries and mutations live in `data/<feature>/`; app-wide state providers live in `providers/`; request middleware is the array in `middleware.ts` (`start.middleware`, `(event, next)`), and HTTP endpoints are `GET`/`POST`… exports under `routes/api/` served by `createAPIHandler`; everything else (state, domain logic, `*.server.ts`) stays in `features/` and `lib/`.

<!-- intent-skills:start -->

# TanStack Intent - before editing files, run the matching guidance command.

tanstackIntent:

- id: "drizzle-kit#drizzle"
  run: "bunx --no-install --package @tanstack/intent intent load drizzle-kit#drizzle"
  for: "Drizzle ORM schemas, relations-v2, queries, and drizzle-kit workflows in apps/web/src/db"
- id: "drizzle-kit#drizzle-migrations"
  run: "bunx --no-install --package @tanstack/intent intent load drizzle-kit#drizzle-migrations"
  for: "Drizzle migrations, db:push, db:generate, and schema snapshots"
- id: "@tanstack/react-start#react-start"
  run: "bunx --no-install --package @tanstack/intent intent load @tanstack/react-start#react-start"
  for: "TanStack Start app setup, SSR, server functions, and route handlers in apps/web"
- id: "@tanstack/start-client-core#start-core"
  run: "bunx --no-install --package @tanstack/intent intent load @tanstack/start-client-core#start-core"
  for: "createServerFn, middleware, server routes, and execution model"
- id: "@tanstack/react-router#react-router"
  run: "bunx --no-install --package @tanstack/intent intent load @tanstack/react-router#react-router"
  for: "File-based routes, loaders, Link/navigation, and search/path params in apps/web/src/routes"
- id: "@tanstack/ai#ai-core"
  run: "bunx --no-install --package @tanstack/intent intent load @tanstack/ai#ai-core"
  for: "Managed AI assistant streaming, tools, adapters, and chat state in apps/web/src/lib/ai"
- id: "@tanstack/react-table#table-state"
  run: "bunx --no-install --package @tanstack/intent intent load @tanstack/react-table#table-state"
  for: "TanStack Table v9 tables (e.g. projects dashboard)"
- id: "@tanstack/react-hotkeys#react-hotkeys"
  run: "bunx --no-install --package @tanstack/intent intent load @tanstack/react-hotkeys#react-hotkeys"
  for: "Keyboard shortcuts and hotkey bindings"
- id: "@tanstack/markdown#render-markdown"
  run: "bunx --no-install --package @tanstack/intent intent load @tanstack/markdown#render-markdown"
  for: "Markdown rendering pipelines"

# For sub-skills (e.g. tool-calling, search-params, drizzle-push), run:

# bunx --no-install --package @tanstack/intent intent list

<!-- intent-skills:end -->
