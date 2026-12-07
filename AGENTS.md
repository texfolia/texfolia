# Texfolia

- Verify with `bun run lint`, `bun run typecheck`, and `bun run test:unit`.
- Never share a `pg.Pool` across Worker requests or Durable Objects, and never hold a Postgres transaction open across R2, Durable Object, or network calls.
- Never hand-edit `packages/ui/src/components/*`.

<!-- intent-skills:start -->
# TanStack Intent - before editing files, run the matching guidance command.
tanstackIntent:
  - id: "drizzle-kit#drizzle"
    run: "bunx --no-install --package @tanstack/intent intent load drizzle-kit#drizzle"
    for: "Drizzle ORM schemas, relations-v2, queries, and drizzle-kit workflows in packages/db"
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
