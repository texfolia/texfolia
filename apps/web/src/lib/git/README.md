# Git integrations

Git integrations for the product app. Texfolia does not host Git (see
[Git integration](../../../../../docs/features/git-integration.md)): every action runs against a
remote linked on an integrated platform. The project's working clone is kept
in R2 as a cache that holds unpushed commits.

Actions run in a Durable Object with 128 MB, so the clone is in memory but the
project's files are not. `repository.ts` is a Git repository without an index, over
a lazily read working tree. `git-fs.ts` is its bounded file system, `archive.ts` its
stored form, and `replace-files.ts` the smallest change that makes a project match a
checkout.

| Module          | Contents                                                                                                                                                                                                                                   |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `schema.ts`     | Client-safe. Actions: `gitActionSchema` and `GitAction` (status, diff, fetch, link, import, unlink, commit, push, pull, branch, checkout), `GitStatus`, `GitResult`. Remote URLs: `gitRemoteSchema`, `gitRemoteMessage`, `gitBranchSchema` |
| `providers.ts`  | Client-safe provider registry: `gitProviders`, `gitProvider`, `gitProviderForHost`, `gitProviderIds`, `isGitProvider`, `hasRepositoryAccess`, `gitHostsLabel`                                                                              |
| `actions.ts`    | `runGit`, `gitBranch` (cached branch for the status bar), `gitAccounts` (connected OAuth accounts), and `collectGitObjects` (R2 cleanup)                                                                                                   |
| `repository.ts` | The lower-level `GitRepository` and `gitHttp`                                                                                                                                                                                              |
| `testing.ts`    | Bun test helpers: `gitServer` (a local `git http-backend` smart HTTP server), `gitCommand`, and in-memory working trees and archives (`memoryFiles`, `repositoryArchive`)                                                                  |

## Adding a platform

Register a provider entry in `providers.ts` with `defineGitProvider` and add its
Better Auth social provider in `#/lib/auth`.

## Checks

```sh
bun test apps/web/src/lib/git
```

`test` needs `git` with `git-http-backend` on `PATH`. The Worker, R2 and
collaboration path is covered by `bun run --cwd apps/web test:git`, which needs
the local Postgres (`bun run infra:start`).
