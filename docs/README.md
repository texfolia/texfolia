# Contributor docs

How Texfolia is built and run. These pages are for people and agents working on
the code. They are not published: user guides and package docs live on
[texfolia.com/docs](https://texfolia.com/docs), from
[`apps/web/content/docs`](../apps/web/README.md#documentation).

Code-level docs sit next to the code they describe: each app's README and
`ARCHITECTURE.md`, the READMEs under `apps/web/src/lib/*`, and each package's
README.

## Development

- [Local development](development/local-development.md): Postgres, MinIO, the
  compiler, secrets, and Stripe webhooks
- [CI selection and caches](development/ci.md): which checks a change runs
- [Releasing the npm packages](development/releasing-packages.md): Changesets,
  the Release workflow, and npm access

## Architecture

- [Project path policy](architecture/source-paths.md)
- [Compile engines](architecture/compile-engines.md): how the engine choice
  reaches a build, and cache separation
- [Compile telemetry](architecture/compile-telemetry.md): structured compile
  events and their boundaries
- [LaTeX toolchain core](architecture/latex-toolchain.md): the shared parser,
  `texfolia.toml`, and diagnostics format, and why
- [Private workspace packages](architecture/web-packages.md): the editor
  libraries `apps/web` imports from `packages/*`, and what stays in the app

## Features

How each feature behaves and is implemented: data, limits, permissions, and how
to verify it. The user-facing description of the same features is in
[`apps/web/content/docs/(guide)`](../apps/web/content/docs/%28guide%29); keep
both in step when behavior changes.

- [Editor workspace](features/editor-workspace.md)
- [Projects dashboard](features/projects.md)
- [Project controls](features/project-controls.md): sharing, organizations,
  trash, duplicates, transfers, comments, and the scratchpad
- [Settings](features/settings.md)
- [Themes](features/themes.md)
- [Git integration](features/git-integration.md)
- [AI assistant](features/ai-assistant.md)
- [Subscription billing](features/billing.md)

## Operations

- [Neon and Hyperdrive](operations/database-deployment.md): first production
  database deploy
- [Public auth abuse protection](operations/auth-abuse-protection.md)
- [Web security headers](operations/security-headers.md)

## Records

Point-in-time reviews, kept for reference. They describe the code as it was.

- [NAT-284 pre-release audit](records/audits/nat-284.md)
- [NAT-299 policy review](records/release/nat-299-policy-review.md)
