# Architectural Invariants

Irreducible constraints not enforced by TypeScript, `check:repo`, or unit tests:

- **Worker & Durable Object DB lifetime:** Create a bounded `pg.Pool` per request/operation and close `db.$client` afterward (e.g. via `waitUntil`). Never share pools across requests or hold them on a Durable Object. Hyperdrive uses transaction pooling (no session advisory locks or cross-transaction `SET`).
- **Transaction boundaries:** Never hold a Postgres transaction open across R2, Durable Object, compiler, email, or billing network calls. For R2 source writes, upload immutable unique-key objects first, then commit under the project row lock; delete uploaded keys on rollback.
- **LaTeX parsers:** The browser editor uses the incremental Lezer parser (`@texfolia/latex`); the CLI and WASM formatter/linter use the Rust `texfolia_core` parser. Keep both emitting the shared diagnostic contract.
- **Integration test databases:** Suites using Postgres go through `testDatabase()` (`apps/web/test/test-database.ts`), which requires a loopback host and `test` in the database name.
