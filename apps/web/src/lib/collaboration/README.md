# Collaboration

Yjs collaboration for project sources: the Durable Object room that syncs,
persists, and flushes collaborative text, the binary WebSocket protocol, and
the browser side (the project's live documents, the Yjs document for an open
file, and its IndexedDB cache).

| Module                    | Contents                                                                                                                                                                                                                                                        |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `protocol.ts`             | The wire protocol: `encodeClientMessage`, `decodeClientMessage`, `encodeServerMessage`, `decodeServerMessage`, their multiplexed forms, `awarenessFrame`, `readAwareness`, `maxCollaborationBytes`, `scratchpadId`, `documentIdSchema`. Safe to import anywhere |
| `documents.ts`, `file.ts` | `CollaborativeDocuments`, which connects documents on demand over one multiplexed socket (`connection.ts`); `CollaborativeFile`, which share-link guests also open on its own socket                                                                            |
| `cache.ts`                | The IndexedDB cache, unsynced markers, and `clearCollaborationCaches`, which signing out runs                                                                                                                                                                   |
| `cleanup.ts`              | `cleanupDeletedCollaboration`, `collectCollaborationSources`, `requestCollaborationCleanup`. Does not load `cloudflare:workers`, so Bun tests can import it                                                                                                     |
| `room.ts`                 | `ProjectCollaboration` (the Durable Object Wrangler binds), with `sources.ts`, `storage.ts` and `usage.ts`. Imports `cloudflare:workers`, so only Worker code loads it                                                                                          |

## Architecture

`ProjectCollaboration` handles Yjs sync, persistence, scratchpad reads, and
exclusive source rewrites (`gitAction`) directly over `#/lib/projects/access`,
`#/lib/builds/client`, and `#/lib/git/actions`.

Work on a document runs in its own queue. Loading a document, and delivering to
someone whose access is unknown, wait for a database inside it. Saving takes the
text in the queue, stores it outside, and records the version in the queue
again.

The scratchpad uses the reserved ID `scratchpad` and `scratchpadAccess`. The
room's storage is its only copy; deleting the project removes it.

## Checks

```sh
bun test apps/web/src/lib/collaboration
```

End-to-end behavior is covered by `bun run --cwd apps/web test:collaboration`
and `test:collaboration-cache`.
