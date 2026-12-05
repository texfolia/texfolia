# Projects

The project aggregate for the product app: project CRUD and settings, the
file-tree nodes, source paths, metadata versions, in-project search, and
composed project access (owners, organizations, collaborators, teams, and share
links).

Import each module directly; there is no barrel. Modules without `.server` in
their name are client-safe.

| Module                                   | Contents                                                                                                                                  |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `project.schema.ts`                      | Project and node request schemas                                                                                                          |
| `paths.ts`, `upload.ts`                  | Path helpers (`projectPaths`, `projectNodePaths`, `newProjectNodePath`, `renamedProjectNodes`, …) and upload planning                     |
| `metadata.ts`, `metadata.server.ts`      | `projectMetadataSchema` and `projectMetadataVersion`; `readProjectMetadata` / `getProjectMetadata`                                        |
| `main-file.ts`, `project-config.ts`      | `projectMainFile`; the settings `texfolia.toml` gives over the defaults (`projectSettings`, `configValueProblem`)                         |
| `search.ts`, `roles.ts`                  | `searchProject` and `applyTextEdits`; project roles and permissions                                                                       |
| `access.ts`                              | `lockProject`, `lockProjectReaders`, `lockManagedProject`, `isProjectManager`, `requireProjectManager`, `sharePrincipal`, `shareLinkIdOf` |
| `projects.server.ts`, `trash.server.ts`  | Project operations (`createProject`, `getProjects`, `getProject`, `renameProject`, …) and the trash lifecycle                             |
| `nodes.server.ts`, `duplicate.server.ts` | Node creation and renames; `duplicateProject`                                                                                             |
| `project-source.server.ts`               | Source reads, node deletion, and `collectProjectSources` (the hourly collection)                                                          |
| `project-import.server.ts`, `live.ts`    | Template and file imports (`createProjectFromFiles`, personal or organization-owned); live channels                                       |
| `write-files.server.ts`                  | `writeProjectFiles`: batch create-or-replace for MCP `write_files`, skipping unchanged content                                            |
| `project-config.server.ts`               | `savedConfigKey` and `savedProjectSettings` for what's saved                                                                              |
| `project.functions.ts`                   | The server functions the browser calls                                                                                                    |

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
