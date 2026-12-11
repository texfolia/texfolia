# Web database

The Drizzle schema and PostgreSQL client. Workers receive their
connection string from the `HYPERDRIVE` binding; local development uses the same
binding against the Postgres container in [`compose.yaml`](../../../../../compose.yaml).
Application code does not use Neon-specific APIs.

```ts
import { createDb } from "#/lib/db";
import { project } from "#/lib/db/schema";
// Or import a single feature module directly:
import { projectComment } from "#/lib/db/schema/comments";
```

## Develop

Copy `apps/web/.env.example` to `apps/web/.env` if it does not exist.
Set `DATABASE_URL` to a loopback database. From the repository root, run
`bun run infra:start` and `bun run db:push` to initialize the schema.

| Command               | What it does                                               |
| --------------------- | ---------------------------------------------------------- |
| `bun run infra:start` | Start Postgres and MinIO and wait for their health checks  |
| `bun run infra:stop`  | Stop Postgres and MinIO. Data stays in the Compose volumes |
| `bun run db:push`     | Apply `schema/index.ts` to the local database              |
| `bun run auth:schema` | Regenerate `auth-schema.ts` from the Better Auth config    |
| `bun run db:generate` | Generate a reviewed migration for deployment               |
| `bun run db:migrate`  | Apply generated migrations                                 |

`bun dev` starts Postgres and runs `db:push` before the apps start. Run
`db:push` after a schema change while the app runs. Local development and CI use `db:push`; no
migrations are tracked until the v1 schema settles. Production must use
committed migrations: see the
[Hyperdrive setup for Neon](https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/postgres-database-providers/neon/).

## Layout

```text
schema/index.ts      Barrel re-exporting all tables and cross-feature relations
schema/projects.ts   Projects, files, compile jobs, tags, and cleanup tables
schema/sharing.ts    Collaborators, teams, share links, share grants, and limits
schema/comments.ts   Anchored review comment threads and comments
schema/settings.ts   Each user's settings.json and keybindings.json
schema/ai.ts         AI settings, chat threads, runs, and billing ledger
auth-schema.ts       Generated Better Auth tables and relations
index.ts             createDb and the pg pool
```

See `schema.test.ts` for schema invariants and `bun run apps/web/test/postgres.ts` for plain-Postgres verification.
