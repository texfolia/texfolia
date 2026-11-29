# Projects

The project aggregate for the product app: project CRUD and settings, the
file-tree nodes, source paths, metadata versions, in-project search, and
composed project access (owners, organizations, collaborators, teams, and share
links).

| Entry point             | Contents                                                                                                                                                                                                                                                                                                                                            |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `#/lib/projects`        | Client-safe contracts: project and node request schemas, `projectMetadataSchema` and `projectMetadataVersion`, path helpers (`projectPaths`, `projectNodePaths`, `newProjectNodePath`, `renamedProjectNodes`, …), and `searchProject`                                                                                                               |
| `#/lib/projects/server` | `lockProject`, `lockProjectReaders`, `lockManagedProject`, `isProjectManager`, `requireProjectManager`, `sharePrincipal`, `shareLinkIdOf`; project operations (`createProject`, `getProjects`, `getProject`, `renameProject`, …); `duplicateProject`; trash lifecycle; node operations; `readProjectMetadata` / `getProjectMetadata`; live channels |

## Access

`lockProject` locks a live project row (exclusively for writes, shared for
reads) and computes the strongest role across personal ownership, organization
membership, collaborators, teams, and share links. `lockProjectReaders` runs
the same check for many principals in one round of queries.

`requireProjectManager` and `lockManagedProject` enforce the stricter check for
sharing, trashing, restoring, permanently deleting, and transferring: the
personal owner, or an organization owner or admin.

## Checks

```sh
bun test apps/web/src/lib/projects
```

Database behavior is covered by `apps/web/test/projects.ts`,
`apps/web/test/postgres.ts`, and `apps/web/test/compile-route.ts`.
