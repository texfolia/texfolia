# Texfolia

## Verification
- `bun run lint` (`check:repo` + `oxlint` + Go/Rust lints)
- `bun run typecheck`
- `bun run test:unit` (fast Bun unit suite)

## Non-testable invariants
- **Database pools (Hyperdrive):** Never share a `pg.Pool` across Worker requests or store one on a Durable Object. Hyperdrive uses transaction pooling — do not rely on session-level advisory locks or `SET` state across transactions.
- **No network I/O inside SQL transactions:** Never hold a Postgres transaction open during R2, Durable Object, compiler, email, or Stripe calls.
- **Stock UI primitives:** Never hand-edit `packages/ui/src/components/*`; customize via semantic tokens, variants, or call-site `className`.

## Domain references
- UI & workspace design judgment: [apps/web/DESIGN.md](apps/web/DESIGN.md)
- Architectural invariants: [docs/architecture/invariants.md](docs/architecture/invariants.md)
