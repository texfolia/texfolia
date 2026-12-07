# Compile client

How the web app starts a compile, follows it to completion, reads its logs and
history, and shares the latest PDF. [`#/lib/builds`](../builds/README.md) runs
the builds; this feature only talks to it.

| Module                    | Contents                                                                                                                                                                                                              |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `compile-project.ts`      | `requestCompilation`: the browser's request and poll loop                                                                                                                                                             |
| `project-build-events.ts` | `ProjectBuildEvents`: the live build stream                                                                                                                                                                           |
| `compile-telemetry.ts`    | Preview timing the browser reports back                                                                                                                                                                               |
| `compile-history.ts`      | Compile timelines and session history                                                                                                                                                                                 |
| `shared-pdf.ts`           | Which PDF a viewer shows while builds come and go                                                                                                                                                                     |
| `sources.ts`              | `compileMetadataVersion` and `sourcesCurrent`: the saved sources' version and whether a build still matches                                                                                                           |
| `route.ts`                | `compileHandlers`: the `/api/compile/$projectId` GET, POST and PATCH handlers                                                                                                                                         |
| `pdf-link.ts`             | `signPdfLink`, `servePdfLink`, `signSynctexLink` and `serveSynctexLink`: 15-minute signed links to a build's PDF (`/api/pdf/$projectId/$jobId`) and `.synctex.gz` (`/api/synctex/$projectId/$jobId`), for MCP clients |

The browser sends only the main file and the metadata version it saw. The route
checks access, reserves the `project_job` row, and submits the build to the
project's `ProjectBuilds` Durable Object through `#/lib/builds/client`.

`ProjectBuildEvents` takes an optional URL decorator, which the share view uses
to add its share token.

## Checks

```sh
bun test apps/web/src/lib/compile
```

The route's end-to-end behavior is covered by
`bun run --cwd apps/web test:compile-route`, which needs
the local Postgres (`bun run infra:start`).
