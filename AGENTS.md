# Texfolia

- Verify with `bun run lint`, `bun run typecheck`, and `bun run test:unit`.
- Never share a `pg.Pool` across Worker requests or Durable Objects, and never hold a Postgres transaction open across R2, Durable Object, or network calls.
- Never hand-edit `packages/ui/src/components/*`.
