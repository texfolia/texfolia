# Collaboration

Yjs collaboration for project sources: the Durable Object room that syncs,
persists, and flushes collaborative text, the binary WebSocket protocol, and
the browser side (the project's live documents, the Yjs document for an open
file, and its IndexedDB cache).

| Entry point                   | Contents                                                                                                                                                                                                                                                                                                                             |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `#/lib/collaboration`         | The wire protocol: `encodeClientMessage`, `decodeClientMessage`, `encodeServerMessage`, `decodeServerMessage`, `awarenessFrame`, `readAwareness`, `collaborationProtocol`, `protocolSearchParam`, `peopleSearchParam`, `outdatedClientMessage`, `maxCollaborationBytes`, `scratchpadId`, `documentIdSchema`. Safe to import anywhere |
| `#/lib/collaboration/browser` | `CollaborativeDocuments`, which connects documents on demand; `CollaborativeFile`; the IndexedDB cache and unsynced-marker helpers in `cache.ts`                                                                                                                                                                                     |
| `#/lib/collaboration/cleanup` | `cleanupDeletedCollaboration`, `collectCollaborationSources`, `requestCollaborationCleanup`. Does not load `cloudflare:workers`, so Bun tests can import it                                                                                                                                                                          |
| `#/lib/collaboration/room`    | `ProjectCollaboration` (the Durable Object Wrangler binds). Imports `cloudflare:workers`, so only Worker code loads it                                                                                                                                                                                                               |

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
