import { createDb, type Db } from "@texfolia/db";
import {
  project,
  projectCollaboration,
  projectNode,
} from "@texfolia/db/schema";
import { DurableObject } from "cloudflare:workers";
import { and, eq, isNull } from "drizzle-orm";
import * as v from "valibot";
import * as Y from "yjs";

import {
  buildsFor,
  invalidateSourceBuild,
  type MetadataSourceUpdate,
  notifyProjectMetadataChanged,
} from "#/lib/builds/client";
import type { CompileResult } from "#/lib/builds/compile-request";
import type { SavedSource } from "#/lib/builds/source-tree";
import { createCommentAnchor } from "#/lib/comments/anchor";
import { DutyAlarm } from "#/lib/duty-alarm";
import { formatChanges } from "#/lib/editor/latex/format-changes";
import type { GitAction } from "#/lib/git/schema";
import { mapLimit } from "#/lib/map-limit";
import {
  lockProject,
  lockProjectReaders,
  shareLinkIdOf,
} from "#/lib/projects/access";
import { liveAccessMs } from "#/lib/projects/roles";
import {
  decodeSource,
  hashSource,
  type saveSourceSchema,
  sourceHashFromKey,
} from "#/lib/storage";
import { withBuckets } from "#/lib/storage/buckets";
import { deletePrefix, prepareSourceBytes } from "#/lib/storage/server";

import {
  awarenessFrame,
  type ClientMessage,
  type CompileMessage,
  type CompileReply,
  decodeClientMessage,
  decodeCompileMessage,
  decodeMultiplexClientMessage,
  documentIdSchema,
  encodeCompileReply,
  encodeMultiplexServerMessage,
  encodeServerMessage,
  maxNameLength,
  type MultiplexClientMessage,
  type MultiplexServerMessage,
  readAwareness,
  scratchpadId,
  type ServerMessage,
} from "./protocol";
import {
  collaborationAccess,
  persistMergedSource,
  projectCollaborationAccess,
  scratchpadAccess,
  type SourceNode,
  sourceNodes,
} from "./sources";
import {
  appendUpdate,
  deleteUpdates,
  initializeChunks,
  readSnapshot,
  readUpdates,
  writeSnapshot,
} from "./storage";
import { checkUpdate, measureUsage, type Usage } from "./usage";

// Stored with each socket, which Durable Objects limit to 2 KiB.
const singleAttachmentSchema = v.object({
  multiplex: v.optional(v.literal(false)),
  projectId: v.pipe(v.string(), v.uuid()),
  nodeId: documentIdSchema,
  userId: v.string(),
  name: v.pipe(
    v.string(),
    v.transform((name) => name.slice(0, maxNameLength)),
  ),
  clientId: v.pipe(v.number(), v.integer(), v.minValue(0)),
  // The cursor is JSON, or null when the tab shows none.
  awareness: v.nullable(
    v.object({
      clock: v.number(),
      cursor: v.nullable(v.string()),
      at: v.number(),
    }),
  ),
});
const multiplexAttachmentSchema = v.object({
  multiplex: v.literal(true),
  sessionId: v.pipe(v.string(), v.uuid()),
  projectId: v.pipe(v.string(), v.uuid()),
  userId: v.string(),
  name: v.pipe(
    v.string(),
    v.transform((name) => name.slice(0, maxNameLength)),
  ),
});
const attachmentSchema = v.union([
  multiplexAttachmentSchema,
  singleAttachmentSchema,
]);
type SingleAttachment = v.InferOutput<typeof singleAttachmentSchema>;
type MultiplexAttachment = v.InferOutput<typeof multiplexAttachmentSchema>;
type Attachment = v.InferOutput<typeof attachmentSchema>;
type DocumentInfo = { nodeId: string; projectId: string };
// A tab's cursor state, parsed; null when it shows none.
type CursorState = ReturnType<typeof readAwareness>["state"];
type AwarenessState = {
  clock: number;
  state: CursorState;
  at: number;
};
const multiplexTag = "multiplex";

function isMultiplex(info: Attachment): info is MultiplexAttachment {
  return info.multiplex === true;
}

function toMultiplexServerMessage(
  message: ServerMessage,
  nodeId?: string,
): MultiplexServerMessage {
  if (message.type === "people") return message;
  if (message.type === "error")
    return nodeId ? { ...message, nodeId } : message;
  if (!nodeId) throw new Error(`Missing nodeId for ${message.type} message`);
  return { ...message, nodeId };
}
type DocumentRow = {
  node_id: string;
  project_id: string;
  object_key: string | null;
  dirty: number;
  updated_at: number;
  size_bytes: number | null;
};
// A node read from Postgres, and the document's version before the read. It is
// only worth applying while the document is still at that version.
type ReadNode = { source: SourceNode; seen: number };
const colors = [
  "#2563eb",
  "#9333ea",
  "#dc2626",
  "#059669",
  "#d97706",
  "#0891b2",
];
// A browser closing without a code is reported as one that cannot be sent back,
// and the closing handshake must be answered for its socket to close.
function closeCode(code: number) {
  return [1005, 1006, 1015].includes(code) ? 1000 : code;
}

// Messages about who else is in the project.
function isPresence(message: ServerMessage) {
  return message.type === "awareness" || message.type === "people";
}

// Autosave waits for typing to pause, but no longer than the max wait, so a
// burst of typing writes one source object rather than one every few seconds.
// Explicit saves, compiles and the last viewer leaving save at once.
const saveIdleMs = 5000;
const saveMaxWaitMs = 30_000;
// The least time between save alarms, so a stuck document cannot spin them.
const saveGapMs = 1000;
const compactDelayMs = 2000;
const saveRetryMs = 5000;
const maxSaveRetryMs = 5 * 60_000;
const compactUpdateCount = 64;
const compactUpdateBytes = 256 * 1024;
// A Worker may have six connections open; bounding concurrent saves keeps
// uploads and commits from competing for them.
const saveConcurrency = 3;
// How long an open but unused document stays in memory.
const idleDocumentMs = 5 * 60_000;
// The queue for messages that no document owns.
const peopleQueue = "people";
const ignore = () => {};

// Changes the document's text with minimal edits.
function replaceText(doc: Y.Doc, value: string) {
  const text = doc.getText("source");
  doc.transact(() => {
    for (const change of formatChanges(text.toString(), value).reverse()) {
      text.delete(change.from, change.to - change.from);
      text.insert(change.from, change.insert);
    }
  });
}

function hashText(value: string) {
  return hashSource(new TextEncoder().encode(value));
}

type Saved = {
  objectKey: string;
  updatedAt: number;
  value: string;
  // Known when this room wrote the object.
  sizeBytes?: number;
};

const isAnonymous = (userId: string) => shareLinkIdOf(userId) !== null;

// The Yjs room for one project: a Durable Object that syncs, persists, and
// flushes collaborative sources. Work on one document runs in that document's
// queue, so documents never wait for each other. Saving a document and checking
// access happen outside the queues.
export class ProjectCollaboration extends DurableObject<Env> {
  private async sourcesChanged(
    projectId: string,
    source?: MetadataSourceUpdate,
  ) {
    await Promise.all([
      invalidateSourceBuild(projectId, this.env.BUILDS),
      notifyProjectMetadataChanged(projectId, this.env.BUILDS, source),
    ]);
  }

  private documents = new Map<string, Y.Doc>();
  private usedAt = new Map<string, number>();
  // Running text and history sizes, so edits are checked without re-encoding.
  private sizes = new WeakMap<Y.Doc, Usage>();
  // Parsed WebSocket attachments cached in memory to avoid Valibot re-parsing.
  private attachments = new WeakMap<WebSocket, Attachment>();
  // In-memory mirror of multiplexed socket subscriptions (persisted in SQLite
  // only for hibernation survival) and purely in-memory cursor awareness.
  private socketDocsLoaded = false;
  private sessionDocs = new Map<string, Map<string, number>>();
  private nodeSessions = new Map<string, Set<string>>();
  private awarenessState = new Map<string, Map<string, AwarenessState>>();
  // In-memory journal counters so keystrokes avoid SQLite aggregate scans and
  // defer snapshot compaction to an alarm.
  private journalStats = new Map<string, { count: number; bytes: number }>();
  private needsCompaction = new Set<string>();
  private queues = new Map<string, Promise<void>>();
  // Set while an operation rewrites files, which holds off everything else.
  private paused: Promise<void> | null = null;
  private pauses: Promise<void> = Promise.resolve();
  // Saves in progress, one per document.
  private saving = new Map<string, Promise<void>>();
  private activeSaves = 0;
  private waitingSaves: (() => void)[] = [];
  private failedSaves = new Map<string, { count: number; retryAt: number }>();
  // Saves' notifications to the project's builds that are still on their way.
  private notifying = new Set<Promise<void>>();
  // Counts a document's accepted edits, so a save knows whether more arrived.
  private edits = new Map<string, number>();
  // When each unsaved document was first and last edited, for the autosave
  // debounce. A dirty document missing here (after a restart, or once nobody
  // has it open) is due at once.
  private unsavedEdits = new Map<string, { first: number; last: number }>();
  // Documents whose row is known to be dirty, so edits skip rewriting it.
  private dirty = new Set<string>();
  // Counts changes to the object a document is saved as.
  private versions = new Map<string, number>();
  // Verified access per user. Revocation paths clear it through invalidateAccess.
  // It expires, and the alarm closes the sockets of people who lost access.
  private access = new Map<string, { canWrite: boolean; at: number }>();
  private accessGeneration = 0;
  private verification: Promise<void> = Promise.resolve();
  // Source node reads waiting for the next batch, by project and file.
  private sourceReads = new Map<
    string,
    Map<string, ReturnType<typeof Promise.withResolvers<SourceNode>>[]>
  >();
  private readingSources = false;
  private alarms: DutyAlarm<"save" | "access" | "compact">;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, withBuckets(env));
    const { sql } = ctx.storage;
    sql.exec(`CREATE TABLE IF NOT EXISTS documents (
      node_id TEXT PRIMARY KEY, project_id TEXT NOT NULL, snapshot BLOB NOT NULL,
      object_key TEXT, dirty INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0)`);
    // The saved object's size, when this room wrote it. Rooms from before it
    // get the column here.
    try {
      sql.exec("ALTER TABLE documents ADD COLUMN size_bytes INTEGER");
    } catch {
      // Already there.
    }
    sql.exec(`CREATE TABLE IF NOT EXISTS updates (
      id INTEGER PRIMARY KEY AUTOINCREMENT, node_id TEXT NOT NULL, data BLOB NOT NULL, bytes INTEGER NOT NULL)`);
    // Objects that unfinished saves may have made the saved version.
    sql.exec(
      "CREATE TABLE IF NOT EXISTS saves (node_id TEXT, object_key TEXT, PRIMARY KEY (node_id, object_key))",
    );
    initializeChunks(sql);
    sql.exec(
      "CREATE INDEX IF NOT EXISTS updates_by_node ON updates (node_id, id)",
    );
    // Subscriptions and awareness for multiplexed project sockets, kept in
    // SQLite so open files are not bounded by the 2 KiB socket attachment limit.
    sql.exec(`CREATE TABLE IF NOT EXISTS socket_docs (
      session_id TEXT NOT NULL, node_id TEXT NOT NULL, client_id INTEGER NOT NULL,
      awareness_clock INTEGER, awareness_cursor TEXT, awareness_at INTEGER,
      PRIMARY KEY (session_id, node_id))`);
    sql.exec(
      "CREATE INDEX IF NOT EXISTS socket_docs_by_node ON socket_docs (node_id)",
    );
    this.alarms = new DutyAlarm(ctx.storage);
    void ctx.blockConcurrencyWhile(async () => {
      if ((await ctx.storage.getAlarm()) !== null) return;
      const now = Date.now();
      if (this.dirtyDocuments().length)
        await this.alarms.planBy("save", now + saveGapMs);
      await this.alarms.setNext();
    });
    ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair("ping", "pong"),
    );
  }

  // Runs operations with the same key one at a time.
  private enqueue<T>(key: string, operation: () => Promise<T>): Promise<T> {
    const next = (this.queues.get(key) ?? Promise.resolve()).then(operation);
    const tail = next.then(ignore, ignore);
    this.queues.set(key, tail);
    void tail.then(() => {
      if (this.queues.get(key) !== tail) return;
      this.queues.delete(key);
      this.release(key);
    });
    return next;
  }

  // Runs an operation in a document's queue. Operations that started in order run
  // in order. Nothing inside a queue may wait for this, or for `save`.
  private async edit<T>(
    nodeId: string,
    operation: () => Promise<T>,
  ): Promise<T> {
    while (this.paused) await this.paused;
    return this.enqueue(nodeId, operation);
  }

  // Runs an operation while no document can change, after what already started.
  private pause<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.pauses.then(async () => {
      const gate = Promise.withResolvers<void>();
      this.paused = gate.promise;
      try {
        while (this.queues.size || this.saving.size)
          await Promise.all([...this.queues.values(), ...this.saving.values()]);
        return await operation();
      } finally {
        this.paused = null;
        gate.resolve();
      }
    });
    this.pauses = next.then(ignore, ignore);
    return next;
  }

  private async withDb<T>(operation: (db: Db) => Promise<T>) {
    const db = createDb(this.env.HYPERDRIVE.connectionString);
    try {
      return await operation(db);
    } finally {
      await db.$client.end();
    }
  }

  private row(nodeId: string): DocumentRow | undefined {
    return this.ctx.storage.sql
      .exec<DocumentRow>(
        "SELECT node_id, project_id, object_key, dirty, updated_at, size_bytes FROM documents WHERE node_id = ?",
        nodeId,
      )
      .toArray()[0];
  }

  private dirtyDocuments() {
    return this.ctx.storage.sql
      .exec<Pick<DocumentRow, "node_id" | "project_id">>(
        "SELECT node_id, project_id FROM documents WHERE dirty <> 0",
      )
      .toArray();
  }

  private openMultiplexSockets() {
    return this.ctx
      .getWebSockets(multiplexTag)
      .filter((ws) => ws.readyState === WebSocket.OPEN);
  }

  private ensureSocketDocsLoaded() {
    if (this.socketDocsLoaded) return;
    const rows = this.ctx.storage.sql
      .exec<{ session_id: string; node_id: string; client_id: number }>(
        "SELECT session_id, node_id, client_id FROM socket_docs",
      )
      .toArray();
    for (const row of rows)
      this.trackSocketDoc(row.session_id, row.node_id, row.client_id);
    this.socketDocsLoaded = true;
  }

  private trackSocketDoc(sessionId: string, nodeId: string, clientId: number) {
    let docs = this.sessionDocs.get(sessionId);
    if (!docs) {
      docs = new Map();
      this.sessionDocs.set(sessionId, docs);
    }
    docs.set(nodeId, clientId);
    let sessions = this.nodeSessions.get(nodeId);
    if (!sessions) {
      sessions = new Set();
      this.nodeSessions.set(nodeId, sessions);
    }
    sessions.add(sessionId);
  }

  private untrackSocketDoc(sessionId: string, nodeId: string) {
    const docs = this.sessionDocs.get(sessionId);
    if (docs) {
      docs.delete(nodeId);
      if (!docs.size) this.sessionDocs.delete(sessionId);
    }
    const sessions = this.nodeSessions.get(nodeId);
    if (sessions) {
      sessions.delete(sessionId);
      if (!sessions.size) this.nodeSessions.delete(nodeId);
    }
    const awareness = this.awarenessState.get(sessionId);
    if (awareness) {
      awareness.delete(nodeId);
      if (!awareness.size) this.awarenessState.delete(sessionId);
    }
  }

  private untrackSession(sessionId: string) {
    const docs = this.sessionDocs.get(sessionId);
    if (docs) {
      for (const nodeId of docs.keys()) {
        const sessions = this.nodeSessions.get(nodeId);
        if (sessions) {
          sessions.delete(sessionId);
          if (!sessions.size) this.nodeSessions.delete(nodeId);
        }
      }
      this.sessionDocs.delete(sessionId);
    }
    this.awarenessState.delete(sessionId);
  }

  private untrackNode(nodeId: string) {
    const sessions = this.nodeSessions.get(nodeId);
    if (sessions) {
      for (const sessionId of sessions) {
        const docs = this.sessionDocs.get(sessionId);
        if (docs) {
          docs.delete(nodeId);
          if (!docs.size) this.sessionDocs.delete(sessionId);
        }
        const awareness = this.awarenessState.get(sessionId);
        if (awareness) {
          awareness.delete(nodeId);
          if (!awareness.size) this.awarenessState.delete(sessionId);
        }
      }
      this.nodeSessions.delete(nodeId);
    }
  }

  private socketDocClientId(sessionId: string, nodeId: string) {
    this.ensureSocketDocsLoaded();
    return this.sessionDocs.get(sessionId)?.get(nodeId);
  }

  private pruneSocketDocs() {
    this.ensureSocketDocsLoaded();
    const active = new Set<string>();
    for (const ws of this.openMultiplexSockets()) {
      const info = this.info(ws);
      if (isMultiplex(info)) active.add(info.sessionId);
    }
    for (const sessionId of this.sessionDocs.keys()) {
      if (!active.has(sessionId)) {
        this.ctx.storage.sql.exec(
          "DELETE FROM socket_docs WHERE session_id = ?",
          sessionId,
        );
        this.untrackSession(sessionId);
      }
    }
  }

  private openSockets(nodeId?: string) {
    if (!nodeId)
      return this.ctx
        .getWebSockets()
        .filter((ws) => ws.readyState === WebSocket.OPEN);
    const legacy = this.ctx
      .getWebSockets(nodeId)
      .filter((ws) => ws.readyState === WebSocket.OPEN);
    this.ensureSocketDocsLoaded();
    const sessions = this.nodeSessions.get(nodeId);
    if (!sessions?.size) return legacy;
    const multiplexed = this.openMultiplexSockets().filter((ws) => {
      const info = this.info(ws);
      return isMultiplex(info) && sessions.has(info.sessionId);
    });
    return [...legacy, ...multiplexed];
  }

  private info(ws: WebSocket): Attachment {
    const cached = this.attachments.get(ws);
    if (cached) return cached;
    const parsed = v.parse(attachmentSchema, ws.deserializeAttachment());
    this.attachments.set(ws, parsed);
    return parsed;
  }

  private version(nodeId: string) {
    return this.versions.get(nodeId) ?? 0;
  }

  private changed(nodeId: string) {
    this.versions.set(nodeId, this.version(nodeId) + 1);
  }

  // Drops a document from memory. Storage has all of it.
  private unload(nodeId: string) {
    this.documents.get(nodeId)?.destroy();
    this.documents.delete(nodeId);
    this.usedAt.delete(nodeId);
    this.journalStats.delete(nodeId);
  }

  // Whether nothing in progress needs the document in memory.
  private settled(nodeId: string) {
    return (
      !this.queues.has(nodeId) &&
      !this.saving.has(nodeId) &&
      !this.row(nodeId)?.dirty
    );
  }

  // Runs when a document has no more work. Nobody is looking at it without a socket.
  private release(nodeId: string) {
    if (
      this.documents.has(nodeId) &&
      this.settled(nodeId) &&
      !this.openSockets(nodeId).length
    )
      this.unload(nodeId);
  }

  private releaseIdle() {
    const before = Date.now() - idleDocumentMs;
    for (const nodeId of this.documents.keys())
      if ((this.usedAt.get(nodeId) ?? 0) < before && this.settled(nodeId))
        this.unload(nodeId);
  }

  private removeDocument(nodeId: string) {
    this.unload(nodeId);
    this.changed(nodeId);
    this.edits.delete(nodeId);
    this.dirty.delete(nodeId);
    this.unsavedEdits.delete(nodeId);
    this.failedSaves.delete(nodeId);
    this.needsCompaction.delete(nodeId);
    // Even when storage fails, nobody goes on editing a deleted file.
    const closedFrame = encodeMultiplexServerMessage({
      type: "closed",
      nodeId,
      reason: "File removed",
    });
    for (const ws of this.openSockets(nodeId)) {
      const info = this.info(ws);
      if (isMultiplex(info)) {
        try {
          ws.send(closedFrame);
        } catch {
          // Socket already closed.
        }
      } else ws.close(1008, "File removed");
    }
    this.ctx.storage.transactionSync(() => {
      const { sql } = this.ctx.storage;
      sql.exec("DELETE FROM socket_docs WHERE node_id = ?", nodeId);
      deleteUpdates(sql, nodeId);
      sql.exec("DELETE FROM snapshot_chunks WHERE node_id = ?", nodeId);
      sql.exec("DELETE FROM saves WHERE node_id = ?", nodeId);
      sql.exec("DELETE FROM documents WHERE node_id = ?", nodeId);
    });
    this.untrackNode(nodeId);
  }

  // Every document this room stores or has open.
  private knownDocuments() {
    this.ensureSocketDocsLoaded();
    const legacy = this.ctx.getWebSockets().flatMap((ws) => {
      const info = this.info(ws);
      return isMultiplex(info) ? [] : [info.nodeId];
    });
    return new Set([
      ...this.ctx.storage.sql
        .exec<Pick<DocumentRow, "node_id">>("SELECT node_id FROM documents")
        .toArray()
        .map((row) => row.node_id),
      ...this.nodeSessions.keys(),
      ...legacy,
    ]);
  }

  // The project's text files. A project in the trash keeps its documents, whose
  // CRDT identities comments and offline edits depend on. Its sockets close when
  // access is verified.
  private async readNodes(db: Db, projectId: string) {
    const known = this.knownDocuments();
    const seen = new Map([...known].map((id) => [id, this.version(id)]));
    const rows = await db
      .select({
        id: projectNode.id,
        objectKey: projectNode.objectKey,
        updatedAt: projectNode.updatedAt,
        cleanupRequestedAt: projectCollaboration.cleanupRequestedAt,
      })
      .from(project)
      .leftJoin(
        projectNode,
        and(
          eq(project.id, projectNode.projectId),
          isNull(projectNode.deletedAt),
          eq(projectNode.kind, "text"),
        ),
      )
      .leftJoin(
        projectCollaboration,
        eq(projectCollaboration.projectId, project.id),
      )
      .where(eq(project.id, projectId));
    const nodes = new Map<string, ReadNode>();
    for (const { id, objectKey, updatedAt } of rows)
      if (id && updatedAt)
        nodes.set(id, {
          source: { objectKey, updatedAt },
          seen: seen.get(id) ?? 0,
        });
    return {
      projectDeleted: rows.length === 0,
      cleanupRequestedAt: rows[0]?.cleanupRequestedAt ?? null,
      // Files created since are left alone.
      removed: [...known].filter((id) =>
        id === scratchpadId ? rows.length === 0 : !nodes.has(id),
      ),
      nodes,
    };
  }

  // Removes the documents of deleted files.
  private async purge(
    projectId: string,
    read: Awaited<ReturnType<ProjectCollaboration["readNodes"]>>,
    existingDb?: Db,
  ) {
    for (const nodeId of read.removed)
      await this.enqueue(nodeId, async () => this.removeDocument(nodeId));
    const { cleanupRequestedAt } = read;
    if (cleanupRequestedAt) {
      const clear = (db: Db) =>
        db
          .update(projectCollaboration)
          .set({ cleanupRequestedAt: null })
          .where(
            and(
              eq(projectCollaboration.projectId, projectId),
              eq(projectCollaboration.cleanupRequestedAt, cleanupRequestedAt),
            ),
          );
      if (existingDb) await clear(existingDb);
      else await this.withDb(clear);
    }
  }

  // Brings documents that are open, or in memory, up to date with sources written
  // outside collaboration. The others are when they load.
  private async reconcile(projectId: string, nodes: Map<string, ReadNode>) {
    this.ensureSocketDocsLoaded();
    const open = new Set([
      ...this.documents.keys(),
      ...this.openSockets().flatMap((ws) => {
        const info = this.info(ws);
        return isMultiplex(info)
          ? [...(this.sessionDocs.get(info.sessionId)?.keys() ?? [])]
          : [info.nodeId];
      }),
    ]);
    for (const nodeId of open) {
      const node = nodes.get(nodeId);
      const row = node && this.row(nodeId);
      if (row && !row.dirty && row.object_key !== node.source.objectKey)
        await this.enqueue(nodeId, () =>
          this.document({ nodeId, projectId }, node),
        );
    }
  }

  async purgeDeletedSources(projectId: string) {
    const read = await this.withDb(async (db) => {
      const nodes = await this.readNodes(db, projectId);
      await this.purge(projectId, nodes, db);
      return nodes;
    });
    if (read.projectDeleted)
      await deletePrefix(this.env.SOURCES, `git/${projectId}/`);
    return { projectDeleted: read.projectDeleted };
  }

  // Loads a document's stored snapshot and updates.
  private load(nodeId: string) {
    const { sql } = this.ctx.storage;
    const { snapshot } = sql
      .exec<{ snapshot: ArrayBuffer }>(
        "SELECT snapshot FROM documents WHERE node_id = ?",
        nodeId,
      )
      .one();
    const doc = new Y.Doc();
    let count = 0;
    let bytes = 0;
    // One transaction, so Yjs cleans up and merges structs once, not per update.
    doc.transact(() => {
      Y.applyUpdate(doc, readSnapshot(sql, nodeId, snapshot));
      for (const update of readUpdates(sql, nodeId)) {
        Y.applyUpdate(doc, update);
        count++;
        bytes += update.byteLength;
      }
    });
    this.journalStats.set(nodeId, { count, bytes });
    if (count >= compactUpdateCount || bytes >= compactUpdateBytes)
      this.needsCompaction.add(nodeId);
    return this.keep(nodeId, doc);
  }

  private keep(nodeId: string, doc: Y.Doc) {
    this.documents.set(nodeId, doc);
    this.usedAt.set(nodeId, Date.now());
    return doc;
  }

  private insertDocument(
    info: DocumentInfo,
    doc: Y.Doc,
    objectKey: string | null,
  ) {
    this.ctx.storage.transactionSync(() => {
      this.ctx.storage.sql.exec(
        "INSERT INTO documents (node_id, project_id, snapshot, object_key) VALUES (?, ?, ?, ?)",
        info.nodeId,
        info.projectId,
        new Uint8Array(),
        objectKey,
      );
      writeSnapshot(
        this.ctx.storage.sql,
        info.nodeId,
        Y.encodeStateAsUpdate(doc),
      );
    });
    this.journalStats.set(info.nodeId, { count: 0, bytes: 0 });
    this.needsCompaction.delete(info.nodeId);
    this.dirty.delete(info.nodeId);
    this.changed(info.nodeId);
    return this.keep(info.nodeId, doc);
  }

  // The scratchpad lives only in this room's storage: it has no node, no source
  // object, and nothing to flush or reconcile.
  private scratchpad(projectId: string) {
    return this.row(scratchpadId)
      ? this.load(scratchpadId)
      : this.insertDocument(
          { nodeId: scratchpadId, projectId },
          new Y.Doc(),
          null,
        );
  }

  // Runs in the document's queue. Loading reconciles with Postgres; a document in
  // memory reconciles only when the caller already read its node, so edits do not
  // query the database.
  // Reads a file's saved version. Reads asked for while one runs wait and go
  // together, so tabs opening at once share a query and a connection.
  private readSourceNode(projectId: string, nodeId: string) {
    const waiter = Promise.withResolvers<SourceNode>();
    let nodes = this.sourceReads.get(projectId);
    if (!nodes) {
      nodes = new Map();
      this.sourceReads.set(projectId, nodes);
    }
    const waiters = nodes.get(nodeId);
    if (waiters) waiters.push(waiter);
    else nodes.set(nodeId, [waiter]);
    if (!this.readingSources) {
      this.readingSources = true;
      queueMicrotask(() => void this.readSourceNodes());
    }
    return waiter.promise;
  }

  private async readSourceNodes() {
    while (this.sourceReads.size) {
      const batches = [...this.sourceReads];
      this.sourceReads.clear();
      await Promise.all(
        batches.map(async ([projectId, nodes]) => {
          try {
            const found = await this.withDb((db) =>
              sourceNodes(db, projectId, [...nodes.keys()]),
            );
            for (const [nodeId, waiters] of nodes) {
              const node = found.get(nodeId);
              for (const waiter of waiters)
                if (node) waiter.resolve(node);
                else waiter.reject(new Error("File not found"));
            }
          } catch (error) {
            for (const waiters of nodes.values())
              for (const waiter of waiters) waiter.reject(error);
          }
        }),
      );
    }
    this.readingSources = false;
  }

  private async document(info: DocumentInfo, read?: ReadNode) {
    const { nodeId, projectId } = info;
    // Nothing changes the version while this runs, but something may have since
    // the node was read.
    const node = read?.seen === this.version(nodeId) ? read.source : undefined;
    const cached = this.documents.get(nodeId);
    if (cached) {
      this.usedAt.set(nodeId, Date.now());
      if (node) await this.reconcileSource(info, cached, node);
      return cached;
    }
    if (nodeId === scratchpadId) return this.scratchpad(projectId);
    const source = node ?? (await this.readSourceNode(projectId, nodeId));
    const row = this.row(nodeId);
    if (!row) {
      const object = source.objectKey
        ? await this.env.SOURCES.get(source.objectKey)
        : null;
      if (source.objectKey && !object)
        throw new Error("Saved source is missing from storage");
      const doc = new Y.Doc();
      doc.getText("source").insert(0, object ? await object.text() : "");
      return this.insertDocument(info, doc, source.objectKey);
    }
    const doc = this.load(nodeId);
    try {
      if (row.dirty && source.objectKey !== row.object_key)
        await this.recover(row, doc, source);
      await this.reconcileSource(info, doc, source);
    } catch (error) {
      this.unload(nodeId);
      throw error;
    }
    return doc;
  }

  // Records a save that committed without this object hearing about it. A pending
  // save that never committed must stay editable, including after quota errors.
  private async recover(row: DocumentRow, doc: Y.Doc, node: SourceNode) {
    const hash = await hashText(doc.getText("source").toString());
    const current =
      Boolean(
        node.objectKey?.startsWith(`projects/${row.project_id}/sources/`),
      ) && sourceHashFromKey(node.objectKey) === hash;
    if (!current && !this.unfinishedSaves(row.node_id).includes(node.objectKey))
      throw new Error(
        "Source changed outside collaboration. Reopen the project before saving.",
      );
    this.recordSave(row.node_id, {
      objectKey: node.objectKey,
      updatedAt: node.updatedAt.getTime(),
      clean: current,
      final: current,
    });
  }

  private unfinishedSaves(nodeId: string): (string | null)[] {
    return this.ctx.storage.sql
      .exec<{ object_key: string }>(
        "SELECT object_key FROM saves WHERE node_id = ?",
        nodeId,
      )
      .toArray()
      .map((row) => row.object_key);
  }

  private recordSave(
    nodeId: string,
    saved: {
      objectKey: string | null;
      updatedAt: number;
      clean: boolean;
      final: boolean;
      sizeBytes?: number;
    },
  ) {
    this.ctx.storage.transactionSync(() => {
      const { sql } = this.ctx.storage;
      sql.exec(
        "UPDATE documents SET object_key = ?, updated_at = ?, size_bytes = ? WHERE node_id = ?",
        saved.objectKey,
        saved.updatedAt,
        saved.sizeBytes ?? null,
        nodeId,
      );
      if (saved.clean)
        sql.exec("UPDATE documents SET dirty = 0 WHERE node_id = ?", nodeId);
      // A version that replaced every other leaves none of them to commit.
      if (saved.final) sql.exec("DELETE FROM saves WHERE node_id = ?", nodeId);
      else
        sql.exec(
          "DELETE FROM saves WHERE node_id = ? AND object_key = ?",
          nodeId,
          saved.objectKey,
        );
    });
    if (saved.clean) this.dirty.delete(nodeId);
    this.changed(nodeId);
  }

  private user(info: Attachment) {
    let hash = 0;
    for (const character of info.userId)
      hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
    return {
      name: info.name,
      color: colors[hash % colors.length] ?? "#2563eb",
    };
  }

  // Records access read since `at`, unless an invalidation during the check may
  // have revoked it.
  private remember(
    readers: Iterable<[string, { canWrite: boolean }]>,
    { generation, at }: { generation: number; at: number },
  ) {
    if (generation !== this.accessGeneration) return;
    for (const [userId, { canWrite }] of readers)
      this.access.set(userId, { canWrite, at });
  }

  private verified(userId: string) {
    const access = this.access.get(userId);
    return access && Date.now() - access.at < liveAccessMs ? access : undefined;
  }

  private disconnect(userIds: ReadonlySet<string>) {
    for (const userId of userIds) this.access.delete(userId);
    for (const ws of this.openSockets())
      if (userIds.has(this.info(ws).userId))
        ws.close(1008, "Project access could not be verified");
  }

  // Checks these users in one transaction, and disconnects everyone who may not
  // read the project. Failure to verify access must never leave a recipient
  // subscribed, so it disconnects them all.
  private async checkAccess(
    projectId: string,
    userIds: readonly string[],
    existingDb?: Db,
  ) {
    const started = { generation: this.accessGeneration, at: Date.now() };
    let readers = new Map<string, { canWrite: boolean }>();
    try {
      const check = (db: Db) =>
        db.transaction((tx) => lockProjectReaders({ tx, projectId, userIds }));
      readers = existingDb ? await check(existingDb) : await this.withDb(check);
    } catch (error) {
      console.error("Collaboration access check failed", { projectId, error });
    }
    this.remember(readers, started);
    this.disconnect(new Set(userIds.filter((id) => !readers.has(id))));
  }

  // Afterward, each of these sockets belongs to a verified user or is closed.
  // Checks take turns, so one covers everyone who waited for it.
  private async verify(sockets: readonly WebSocket[]) {
    const unverified = () => {
      const users = new Map<string, string>();
      for (const ws of sockets) {
        if (ws.readyState !== WebSocket.OPEN) continue;
        const { userId, projectId } = this.info(ws);
        if (!this.verified(userId)) users.set(userId, projectId);
      }
      return users;
    };
    while (unverified().size) {
      const check = this.verification.then(async () => {
        const users = unverified();
        const [projectId] = users.values();
        if (projectId) await this.checkAccess(projectId, [...users.keys()]);
      });
      this.verification = check.catch(ignore);
      await check;
    }
  }

  // Revocation paths call this after committing the access change. Later
  // deliveries re-verify, and the alarm closes revoked sockets that receive
  // nothing.
  async invalidateAccess(userIds?: string[]) {
    this.accessGeneration++;
    if (userIds) for (const userId of userIds) this.access.delete(userId);
    else this.access.clear();
    // An alarm running now forgets duties planned until it started.
    if (this.openSockets().length)
      await this.alarms.plan("access", Date.now() + 1);
  }

  // Verifies everyone connected, which closes sockets of people whose revocation
  // this room missed, and catches up with files changed or deleted elsewhere.
  private async checkProject() {
    this.releaseIdle();
    this.pruneSocketDocs();
    const users = new Set<string>();
    let projectId: string | undefined;
    for (const ws of this.openSockets()) {
      const info = this.info(ws);
      ({ projectId } = info);
      users.add(info.userId);
    }
    if (!projectId) return;
    const project = projectId;
    const read = await this.withDb(async (db) => {
      await this.checkAccess(project, [...users], db);
      if (!this.openSockets().length) return null;
      const nodes = await this.readNodes(db, project);
      await this.purge(project, nodes, db);
      return nodes;
    });
    if (read) await this.reconcile(project, read.nodes);
  }

  private receives(ws: WebSocket, presence: boolean) {
    if (ws.readyState !== WebSocket.OPEN) return false;
    // Anonymous share-link viewers never see who else is in the project.
    return !(presence && isAnonymous(this.info(ws).userId));
  }

  private async deliver(
    sockets: readonly WebSocket[],
    message: ServerMessage,
    nodeId?: string,
  ) {
    const presence = isPresence(message);
    let legacyFrame: string | Uint8Array | undefined;
    let multiplexFrame: string | Uint8Array | undefined;
    const legacyRecipients: WebSocket[] = [];
    const multiplexRecipients: WebSocket[] = [];
    for (const ws of sockets) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      const info = this.info(ws);
      if (isMultiplex(info)) {
        multiplexFrame ??= encodeMultiplexServerMessage(
          toMultiplexServerMessage(message, nodeId),
        );
        if (this.receives(ws, presence)) multiplexRecipients.push(ws);
      } else {
        legacyFrame ??= encodeServerMessage(message);
        if (this.receives(ws, presence)) legacyRecipients.push(ws);
      }
    }
    const recipients = [...legacyRecipients, ...multiplexRecipients];
    if (!recipients.length) return;
    await this.verify(recipients);
    if (legacyFrame !== undefined)
      for (const ws of legacyRecipients)
        if (ws.readyState === WebSocket.OPEN) ws.send(legacyFrame);
    if (multiplexFrame !== undefined)
      for (const ws of multiplexRecipients)
        if (ws.readyState === WebSocket.OPEN) ws.send(multiplexFrame);
  }

  private send(ws: WebSocket, message: ServerMessage, nodeId?: string) {
    return this.deliver([ws], message, nodeId);
  }

  private broadcast(
    nodeId: string,
    message: ServerMessage,
    except?: WebSocket,
  ) {
    return this.deliver(
      this.openSockets(nodeId).filter((ws) => ws !== except),
      message,
      nodeId,
    );
  }

  // Signed-in users with an open file, leaving out the `closing` socket (or one
  // document on it). When a user has several files open, prefer the document
  // with the most recent awareness activity so `nodeId` reflects their active file.
  private present(closing?: WebSocket, closingNodeId?: string) {
    this.ensureSocketDocsLoaded();
    const users = new Map<
      string,
      { info: Attachment; nodeId: string; at: number }
    >();
    for (const ws of this.openSockets()) {
      const info = this.info(ws);
      if (isMultiplex(info)) {
        if (ws === closing && !closingNodeId) continue;
        if (isAnonymous(info.userId)) continue;
        const docs = this.sessionDocs.get(info.sessionId);
        if (!docs) continue;
        const sessionAwareness = this.awarenessState.get(info.sessionId);
        for (const nodeId of docs.keys()) {
          if (ws === closing && closingNodeId === nodeId) continue;
          const at = sessionAwareness?.get(nodeId)?.at ?? 0;
          const existing = users.get(info.userId);
          if (!existing || at >= existing.at)
            users.set(info.userId, { info, nodeId, at });
        }
        continue;
      }
      if (ws === closing) continue;
      if (isAnonymous(info.userId)) continue;
      const at = info.awareness?.at ?? 0;
      const existing = users.get(info.userId);
      if (!existing || at >= existing.at)
        users.set(info.userId, { info, nodeId: info.nodeId, at });
    }
    return users;
  }

  private people(closing?: WebSocket, closingNodeId?: string): ServerMessage {
    return {
      type: "people",
      people: [...this.present(closing, closingNodeId).values()].map(
        ({ info, nodeId }) => ({
          ...this.user(info),
          nodeId,
        }),
      ),
    };
  }

  // Tells every tab who is in the project. Tabs only connect to open files, so
  // awareness alone would miss people working in other files. Lists are sent in
  // the order they were made.
  private broadcastPeople(
    except: WebSocket,
    closing?: WebSocket,
    closingNodeId?: string,
  ) {
    this.ctx.waitUntil(
      this.enqueue(peopleQueue, () =>
        this.deliver(
          this.openSockets().filter((ws) => ws !== except),
          this.people(closing, closingNodeId),
        ),
      ).catch((error: unknown) =>
        console.error("Collaboration presence failed", { error }),
      ),
    );
  }

  override async fetch(request: Request) {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
      return new Response("WebSocket required", { status: 426 });
    const info = v.parse(
      attachmentSchema,
      JSON.parse(request.headers.get("X-Collaboration-Session") ?? "null"),
    );
    const { projectId, userId } = info;
    const started = { generation: this.accessGeneration, at: Date.now() };
    const access = { register: true };
    if (isMultiplex(info)) {
      let canWrite: boolean;
      try {
        ({ canWrite } = await this.withDb((db) =>
          projectCollaborationAccess(db, projectId, userId, access),
        ));
      } catch (error) {
        if (error instanceof Error && error.message === "Project not found")
          return new Response("Project not found", { status: 404 });
        throw error;
      }
      this.remember([[userId, { canWrite }]], started);
      if (!this.verified(userId)) await this.checkAccess(projectId, [userId]);
      if (!this.verified(userId))
        return new Response("Project not found", { status: 404 });
      const pair = new WebSocketPair();
      pair[1].serializeAttachment(info);
      this.attachments.set(pair[1], info);
      this.ctx.acceptWebSocket(pair[1], [multiplexTag]);
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    const { nodeId } = info;
    const seen = this.version(nodeId);
    let node: SourceNode | undefined;
    let canWrite: boolean;
    try {
      ({ node, canWrite } = await this.withDb(async (db) =>
        nodeId === scratchpadId
          ? {
              node: undefined,
              ...(await scratchpadAccess(db, projectId, userId, access)),
            }
          : collaborationAccess(db, projectId, nodeId, userId, access),
      ));
    } catch (error) {
      if (
        error instanceof Error &&
        ["Project not found", "File not found"].includes(error.message)
      )
        return new Response("File not found", { status: 404 });
      throw error;
    }
    return this.edit(nodeId, async () => {
      await this.document(info, node && { source: node, seen });
      this.remember([[userId, { canWrite }]], started);
      // Access may have been revoked since the check.
      if (!this.verified(userId)) await this.checkAccess(projectId, [userId]);
      if (!this.verified(userId))
        return new Response("File not found", { status: 404 });
      const joined = !isAnonymous(userId) && !this.present().has(userId);
      const pair = new WebSocketPair();
      pair[1].serializeAttachment(info);
      this.attachments.set(pair[1], info);
      this.ctx.acceptWebSocket(pair[1], [nodeId]);
      // The new socket asks for the list itself, when it synchronizes.
      if (joined) this.broadcastPeople(pair[1]);
      return new Response(null, { status: 101, webSocket: pair[0] });
    });
  }

  // Runs in the document's queue. `from` already has the edit, so it isn't sent back.
  private async apply(info: DocumentInfo, bytes: Uint8Array, from?: WebSocket) {
    const { nodeId } = info;
    const doc = await this.document(info);
    // Sources are dirty until saved; the scratchpad's storage is this room.
    const saves = nodeId !== scratchpadId;
    const markDirty = saves && !this.dirty.has(nodeId);
    const usage = checkUpdate(
      doc,
      this.sizes.get(doc) ?? measureUsage(doc),
      bytes,
    );
    Y.applyUpdate(doc, bytes);
    this.sizes.set(doc, usage);
    this.edits.set(nodeId, (this.edits.get(nodeId) ?? 0) + 1);
    try {
      this.ctx.storage.transactionSync(() => {
        appendUpdate(this.ctx.storage.sql, nodeId, bytes);
        if (markDirty)
          this.ctx.storage.sql.exec(
            "UPDATE documents SET dirty = 1 WHERE node_id = ?",
            nodeId,
          );
      });
      if (markDirty) this.dirty.add(nodeId);
    } catch (error) {
      // Reload from storage so the room never holds an unpersisted update.
      this.unload(nodeId);
      throw error;
    }
    const stats = this.journalStats.get(nodeId) ?? { count: 0, bytes: 0 };
    stats.count += 1;
    stats.bytes += bytes.byteLength;
    this.journalStats.set(nodeId, stats);
    const shouldCompact =
      stats.count >= compactUpdateCount || stats.bytes >= compactUpdateBytes;
    if (shouldCompact) this.needsCompaction.add(nodeId);
    if (saves) {
      const now = Date.now();
      const unsaved = this.unsavedEdits.get(nodeId);
      if (unsaved) unsaved.last = now;
      else this.unsavedEdits.set(nodeId, { first: now, last: now });
      // Moves only earlier, so a keystroke rarely touches the alarm.
      await this.alarms.planBy("save", this.saveDueAt(nodeId));
    } else if (shouldCompact)
      await this.alarms.planBy("compact", Date.now() + compactDelayMs);
    await this.broadcast(nodeId, { type: "update", update: bytes }, from);
  }

  private compactLoaded(nodeId: string) {
    if (!this.needsCompaction.has(nodeId)) return;
    const row = this.row(nodeId);
    if (!row) {
      this.needsCompaction.delete(nodeId);
      return;
    }
    const doc = this.documents.get(nodeId) ?? this.load(nodeId);
    const snapshot = Y.encodeStateAsUpdate(doc);
    this.ctx.storage.transactionSync(() => {
      writeSnapshot(this.ctx.storage.sql, nodeId, snapshot);
      deleteUpdates(this.ctx.storage.sql, nodeId);
    });
    const usage = this.sizes.get(doc);
    if (usage) usage.historyBytes = snapshot.byteLength;
    this.journalStats.set(nodeId, { count: 0, bytes: 0 });
    this.needsCompaction.delete(nodeId);
  }

  private async compactDocument(nodeId: string) {
    await this.enqueue(nodeId, async () => {
      this.compactLoaded(nodeId);
    });
  }

  private async compactPending() {
    for (const nodeId of this.needsCompaction)
      await this.compactDocument(nodeId);
  }

  // Handles cursor/awareness updates purely in memory without blocking behind
  // document edits, touching SQLite, or waking unloaded Yjs documents.
  private async handleMultiplexAwareness(
    ws: WebSocket,
    info: MultiplexAttachment,
    data: Extract<MultiplexClientMessage, { type: "awareness" }>,
  ) {
    if (ws.readyState !== WebSocket.OPEN) return;
    const { nodeId } = data;
    try {
      await this.verify([ws]);
      const access = this.verified(info.userId);
      if (!access) throw new Error("Project not found");
      if (isAnonymous(info.userId)) return;
      const clientId = this.socketDocClientId(info.sessionId, nodeId);
      if (clientId === undefined) return;
      const { clock, state } = readAwareness(data.update, clientId);
      let sessionAwareness = this.awarenessState.get(info.sessionId);
      const prev = sessionAwareness?.get(nodeId);
      if (prev && clock < prev.clock) return;
      const previousActiveNodeId = this.present().get(info.userId)?.nodeId;
      if (!sessionAwareness) {
        sessionAwareness = new Map();
        this.awarenessState.set(info.sessionId, sessionAwareness);
      }
      sessionAwareness.set(nodeId, { clock, state, at: Date.now() });
      await this.broadcast(
        nodeId,
        this.presenceFor(info, clientId, clock, state),
        ws,
      );
      if (previousActiveNodeId !== nodeId) this.broadcastPeople(ws);
    } catch (error) {
      await this.reportError(ws, error, undefined, nodeId);
    }
  }

  private async handleSingleAwareness(
    ws: WebSocket,
    info: SingleAttachment,
    data: Extract<ClientMessage, { type: "awareness" }>,
  ) {
    if (ws.readyState !== WebSocket.OPEN) return;
    try {
      await this.verify([ws]);
      const access = this.verified(info.userId);
      if (!access) throw new Error("Project not found");
      if (isAnonymous(info.userId)) return;
      const { clock, cursor, state } = readAwareness(
        data.update,
        info.clientId,
      );
      if (info.awareness && clock < info.awareness.clock) return;
      const previousActiveNodeId = this.present().get(info.userId)?.nodeId;
      info.awareness = { clock, cursor, at: Date.now() };
      await this.broadcast(
        info.nodeId,
        this.presenceFor(info, info.clientId, clock, state),
        ws,
      );
      if (previousActiveNodeId !== info.nodeId) this.broadcastPeople(ws);
    } catch (error) {
      await this.reportError(ws, error);
    }
  }

  override async webSocketMessage(
    ws: WebSocket,
    message: string | ArrayBuffer,
  ) {
    const info = this.info(ws);
    if (isMultiplex(info)) {
      let data: MultiplexClientMessage | CompileMessage;
      try {
        data =
          decodeCompileMessage(message) ??
          decodeMultiplexClientMessage(message, documentIdSchema);
      } catch (error) {
        await this.reportError(ws, error);
        return;
      }
      if (data.type === "compile") {
        await this.compile(ws, info, data);
        return;
      }
      if (data.type === "awareness") {
        await this.handleMultiplexAwareness(ws, info, data);
        return;
      }
      const saveId = await this.edit(data.nodeId, () =>
        this.receiveMultiplex(ws, info, data),
      );
      if (!saveId) return;
      try {
        const saved = await this.save(data.nodeId);
        if (!saved) throw new Error("File not found");
        await this.send(
          ws,
          { type: "saved", id: saveId, ...saved },
          data.nodeId,
        );
      } catch (error) {
        await this.reportError(ws, error, saveId, data.nodeId);
      }
      return;
    }
    let data: ClientMessage;
    try {
      data = decodeClientMessage(message);
    } catch (error) {
      await this.reportError(ws, error);
      return;
    }
    if (data.type === "awareness") {
      await this.handleSingleAwareness(ws, info, data);
      return;
    }
    const saveId = await this.edit(info.nodeId, () =>
      this.receive(ws, info, data),
    );
    if (!saveId) return;
    // Saving must not hold up the document's edits.
    try {
      const saved = await this.save(info.nodeId);
      if (!saved) throw new Error("File not found");
      await this.send(ws, { type: "saved", id: saveId, ...saved });
    } catch (error) {
      await this.reportError(ws, error, saveId);
    }
  }

  // Saves every unsaved document, collaborators' too, and then builds the
  // saved project, so a compile takes one trip from the browser.
  private async compile(
    ws: WebSocket,
    info: MultiplexAttachment,
    message: CompileMessage,
  ) {
    const { id } = message;
    const { projectId } = info;
    const reply = (frame: CompileReply) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(encodeCompileReply(frame));
    };
    const fail = (status: number, error: string, fileId?: string) =>
      reply({
        type: "compile-failed",
        id,
        status,
        error,
        ...(fileId ? { fileId } : {}),
      });
    // A socket whose access is gone is closed.
    await this.verify([ws]);
    const access = this.verified(info.userId);
    if (!access) return;
    if (!access.canWrite || isAnonymous(info.userId)) {
      fail(403, "Viewers cannot compile this project");
      return;
    }
    // Edits sent before this message are in their documents' queues.
    await Promise.all(this.queues.values());
    const saved: SavedSource[] = [];
    const failures: { nodeId: string; error: unknown }[] = [];
    await Promise.all(
      this.dirtyDocuments().map(async ({ node_id: nodeId }) => {
        try {
          const result = await this.save(nodeId);
          if (result)
            saved.push({
              nodeId,
              objectKey: result.objectKey,
              updatedAt: result.updatedAt,
              sizeBytes: result.sizeBytes,
            });
        } catch (error) {
          failures.push({ nodeId, error });
        }
      }),
    );
    const [failed] = failures;
    if (failed) {
      const { error, nodeId } = failed;
      fail(
        409,
        error instanceof Error ? error.message : "Sources could not be saved",
        nodeId,
      );
      return;
    }
    // A save's notice reaching the builds after the build would mark it stale.
    await Promise.all(this.notifying);
    const savedIds = new Set(saved.map((source) => source.nodeId));
    const known = this.ctx.storage.sql
      .exec<
        Pick<
          DocumentRow,
          "node_id" | "object_key" | "updated_at" | "size_bytes"
        >
      >(
        "SELECT node_id, object_key, updated_at, size_bytes FROM documents WHERE dirty = 0 AND node_id <> ?",
        scratchpadId,
      )
      .toArray()
      .flatMap((row) =>
        savedIds.has(row.node_id)
          ? []
          : [
              {
                nodeId: row.node_id,
                objectKey: row.object_key,
                updatedAt: row.updated_at,
                ...(row.size_bytes === null
                  ? {}
                  : { sizeBytes: row.size_bytes }),
              },
            ],
      );
    let result: CompileResult;
    try {
      result = await (
        await buildsFor(projectId, this.env.BUILDS)
      ).compile(projectId, {
        id,
        userId: info.userId,
        builtBy: info.name,
        mainFile: message.mainFile,
        clean: message.clean,
        fast: message.fast,
        auto: message.auto,
        editor: message.editor,
        structure: message.structure,
        saved,
        known,
      });
    } catch (error) {
      // The answer is lost, not necessarily the build: the tab checks the job.
      console.error("Compile submission failed", { projectId, id, error });
      reply({ type: "compiled", id });
      return;
    }
    if (result.ok)
      reply({
        type: "compiled",
        id,
        ...(result.revision === undefined ? {} : { revision: result.revision }),
      });
    else
      reply({
        type: "compile-failed",
        id,
        status: result.status,
        error: result.error,
        ...(result.retryAfter === undefined
          ? {}
          : { retryAfter: result.retryAfter }),
      });
  }

  private reportError(
    ws: WebSocket,
    error: unknown,
    id?: string,
    nodeId?: string,
  ) {
    return this.send(
      ws,
      {
        type: "error",
        message:
          error instanceof Error ? error.message : "Collaboration failed",
        ...(id ? { id } : {}),
      },
      nodeId,
    );
  }

  private async sendPeerAwareness(ws: WebSocket, nodeId: string) {
    this.ensureSocketDocsLoaded();
    const cutoff = Date.now() - 30_000;
    const messages: ServerMessage[] = [];
    for (const peer of this.openSockets(nodeId)) {
      if (peer === ws) continue;
      const other = this.info(peer);
      if (isMultiplex(other)) {
        const clientId = this.sessionDocs.get(other.sessionId)?.get(nodeId);
        const awareness = this.awarenessState.get(other.sessionId)?.get(nodeId);
        if (clientId !== undefined && awareness && awareness.at >= cutoff)
          messages.push(
            this.presenceFor(other, clientId, awareness.clock, awareness.state),
          );
      } else if (other.awareness && other.awareness.at >= cutoff)
        messages.push(this.presence(other));
    }
    // Each peer's presence stands alone, so the order they arrive in is moot.
    await Promise.all(
      messages.map((message) => this.send(ws, message, nodeId)),
    );
  }

  // Handles a multiplexed message in its document's queue.
  private async receiveMultiplex(
    ws: WebSocket,
    info: MultiplexAttachment,
    data: Exclude<MultiplexClientMessage, { type: "awareness" }>,
  ) {
    if (ws.readyState !== WebSocket.OPEN) return undefined;
    const { nodeId } = data;
    const requestId = data.type === "save" ? data.id : undefined;
    try {
      if (data.type === "close") {
        const clientId = this.socketDocClientId(info.sessionId, nodeId);
        const awareness = this.awarenessState.get(info.sessionId)?.get(nodeId);
        this.ctx.storage.sql.exec(
          "DELETE FROM socket_docs WHERE session_id = ? AND node_id = ?",
          info.sessionId,
          nodeId,
        );
        this.untrackSocketDoc(info.sessionId, nodeId);
        if (clientId !== undefined) {
          const update = awarenessFrame(
            clientId,
            (awareness?.clock ?? 0) + 1,
            null,
          );
          await this.broadcast(nodeId, { type: "awareness", update }, ws);
          if (!isAnonymous(info.userId)) this.broadcastPeople(ws);
        }
        await this.saveWhenClosed(nodeId);
        return undefined;
      }
      await this.verify([ws]);
      const access = this.verified(info.userId);
      if (!access) throw new Error("Project not found");
      if (nodeId === scratchpadId && isAnonymous(info.userId))
        throw new Error("File not found");
      const docInfo: DocumentInfo = { projectId: info.projectId, nodeId };
      const doc = await this.document(docInfo);
      switch (data.type) {
        case "sync": {
          const joined =
            !isAnonymous(info.userId) && !this.present().has(info.userId);
          this.ctx.storage.sql.exec(
            `INSERT INTO socket_docs (session_id, node_id, client_id) VALUES (?, ?, ?)
             ON CONFLICT (session_id, node_id) DO UPDATE SET client_id = excluded.client_id`,
            info.sessionId,
            nodeId,
            data.clientId,
          );
          this.ensureSocketDocsLoaded();
          this.trackSocketDoc(info.sessionId, nodeId, data.clientId);
          const row = this.row(nodeId);
          await this.send(
            ws,
            {
              type: "sync",
              update: Y.encodeStateAsUpdate(doc, data.vector),
              vector: Y.encodeStateVector(doc),
              dirty: Boolean(row?.dirty),
              objectKey: row?.object_key ?? null,
              canWrite: access.canWrite,
              user: this.user(info),
            },
            nodeId,
          );
          if (joined) this.broadcastPeople(ws);
          await this.send(ws, this.people());
          await this.sendPeerAwareness(ws, nodeId);
          break;
        }
        case "update":
          if (!access.canWrite)
            throw new Error("Viewers cannot edit documents");
          if (this.socketDocClientId(info.sessionId, nodeId) === undefined)
            throw new Error("File is not synchronized");
          await this.apply(docInfo, data.update, ws);
          break;
        case "save":
          if (!access.canWrite)
            throw new Error("Viewers cannot edit documents");
          if (this.socketDocClientId(info.sessionId, nodeId) === undefined)
            throw new Error("File is not synchronized");
          if (nodeId !== scratchpadId) return data.id;
          if (this.needsCompaction.has(nodeId)) this.compactLoaded(nodeId);
          await this.send(
            ws,
            {
              type: "saved",
              id: data.id,
              value: doc.getText("source").toString(),
              objectKey: null,
              updatedAt: Date.now(),
            },
            nodeId,
          );
          break;
      }
    } catch (error) {
      await this.reportError(ws, error, requestId, nodeId);
    }
    return undefined;
  }

  // Handles a message in its document's queue, and returns the ID of a save
  // request, which the caller finishes outside it.
  private async receive(
    ws: WebSocket,
    info: SingleAttachment,
    data: Exclude<ClientMessage, { type: "awareness" }>,
  ) {
    if (ws.readyState !== WebSocket.OPEN) return undefined;
    let requestId: string | undefined;
    try {
      const { nodeId } = info;
      if (data.type === "save") requestId = data.id;
      await this.verify([ws]);
      const access = this.verified(info.userId);
      if (!access) throw new Error("Project not found");
      const doc = await this.document(info);
      switch (data.type) {
        case "sync": {
          const row = this.row(nodeId);
          await this.send(ws, {
            type: "sync",
            update: Y.encodeStateAsUpdate(doc, data.vector),
            vector: Y.encodeStateVector(doc),
            dirty: Boolean(row?.dirty),
            objectKey: row?.object_key ?? null,
            canWrite: access.canWrite,
            user: this.user(info),
          });
          await this.send(ws, this.people());
          await this.sendPeerAwareness(ws, nodeId);
          break;
        }
        case "update":
          if (!access.canWrite)
            throw new Error("Viewers cannot edit documents");
          await this.apply(info, data.update, ws);
          break;
        case "save":
          if (!access.canWrite)
            throw new Error("Viewers cannot edit documents");
          if (nodeId !== scratchpadId) return data.id;
          if (this.needsCompaction.has(nodeId)) this.compactLoaded(nodeId);
          // Accepted scratchpad edits are already stored.
          await this.send(ws, {
            type: "saved",
            id: data.id,
            value: doc.getText("source").toString(),
            objectKey: null,
            updatedAt: Date.now(),
          });
          break;
      }
    } catch (error) {
      await this.reportError(ws, error, requestId);
    }
    return undefined;
  }

  private presenceFor(
    info: Attachment,
    clientId: number,
    clock: number,
    state: CursorState,
  ): ServerMessage {
    return {
      type: "awareness",
      update: awarenessFrame(
        clientId,
        clock,
        state && { cursor: state.cursor, user: this.user(info) },
      ),
    };
  }

  private presence(info: SingleAttachment): ServerMessage {
    const { clock, cursor } = info.awareness ?? { clock: 0, cursor: null };
    // Socket attachments keep the cursor as JSON to stay small.
    const state =
      cursor === null
        ? null
        : { cursor: JSON.parse(cursor) as NonNullable<CursorState>["cursor"] };
    return this.presenceFor(info, info.clientId, clock, state);
  }

  // Saves a document's current text. Returns null when the file is gone.
  private async save(nodeId: string) {
    while (this.paused) await this.paused;
    return this.saveNow(nodeId);
  }

  // Saves of one document take turns, outside its queue.
  private async saveNow(nodeId: string): Promise<Saved | null> {
    const next = (this.saving.get(nodeId) ?? Promise.resolve()).then(() =>
      this.persist(nodeId),
    );
    const settled = next.then(ignore, ignore);
    this.saving.set(nodeId, settled);
    void settled.then(() => {
      if (this.saving.get(nodeId) !== settled) return;
      this.saving.delete(nodeId);
      this.release(nodeId);
    });
    const result = await next;
    if (!result) return null;
    const { saved } = result;
    if (!result.unchanged) {
      const notified = this.sourcesChanged(result.projectId, {
        nodeId,
        objectKey: saved.objectKey,
        updatedAt: saved.updatedAt,
        sizeBytes: saved.sizeBytes,
      }).finally(() => this.notifying.delete(notified));
      this.notifying.add(notified);
      this.ctx.waitUntil(notified);
    }
    return saved;
  }

  private async limitSaves<T>(operation: () => Promise<T>) {
    if (this.activeSaves >= saveConcurrency)
      await new Promise<void>((resolve) => this.waitingSaves.push(resolve));
    else this.activeSaves++;
    try {
      return await operation();
    } finally {
      // Hand the place to the next in line, if any.
      const next = this.waitingSaves.shift();
      if (next) next();
      else this.activeSaves--;
    }
  }

  private async persist(nodeId: string) {
    const read = await this.enqueue(nodeId, async () => {
      const row = this.row(nodeId);
      if (!row) return null;
      const doc = this.documents.get(nodeId) ?? this.load(nodeId);
      const value = doc.getText("source").toString();
      // Saved by this room with no edit since, as when a compile saved it.
      const current: Saved | undefined =
        !row.dirty && row.updated_at > 0 && row.object_key
          ? {
              objectKey: row.object_key,
              updatedAt: row.updated_at,
              value,
              ...(row.size_bytes === null ? {} : { sizeBytes: row.size_bytes }),
            }
          : undefined;
      return {
        projectId: row.project_id,
        value,
        current,
        edits: this.edits.get(nodeId) ?? 0,
        startedAt: Date.now(),
      };
    });
    if (!read) return null;
    if (read.current)
      return {
        projectId: read.projectId,
        saved: read.current,
        unchanged: true,
      };
    // Encoding and hashing stay out of the queue, so edits keep flowing.
    const upload = await prepareSourceBytes(
      read.projectId,
      new TextEncoder().encode(read.value),
    );
    const pending = await this.enqueue(nodeId, async () => {
      const row = this.row(nodeId);
      // Removed meanwhile.
      if (!row) return null;
      const expectedObjectKeys = [
        row.object_key,
        ...this.unfinishedSaves(nodeId),
      ];
      // Once this commits, a lost answer must not look like a foreign change.
      this.ctx.storage.sql.exec(
        "INSERT OR IGNORE INTO saves VALUES (?, ?)",
        nodeId,
        upload.objectKey,
      );
      return expectedObjectKeys;
    });
    if (!pending) return null;
    const { projectId, value, edits, startedAt } = read;
    const expectedObjectKeys = pending;
    let version;
    try {
      version = await this.limitSaves(() =>
        persistMergedSource({
          withDb: (operation) => this.withDb(operation),
          bucket: this.env.SOURCES,
          projectId,
          nodeId,
          expectedObjectKeys,
          upload,
        }),
      );
    } catch (error) {
      // Loading again finds out whether the save committed.
      await this.enqueue(nodeId, async () => this.unload(nodeId));
      throw error;
    }
    const saved = await this.enqueue(nodeId, async () => {
      if (!version) {
        this.removeDocument(nodeId);
        return null;
      }
      // Otherwise the document was removed meanwhile.
      if (this.unfinishedSaves(nodeId).includes(upload.objectKey)) {
        const clean = (this.edits.get(nodeId) ?? 0) === edits;
        this.recordSave(nodeId, {
          ...version,
          clean,
          final: true,
          sizeBytes: Number(upload.sizeBytes),
        });
        this.failedSaves.delete(nodeId);
        if (clean) this.unsavedEdits.delete(nodeId);
        else {
          // The edits that missed this save came after it read the text.
          const unsaved = this.unsavedEdits.get(nodeId);
          if (unsaved) unsaved.first = Math.max(unsaved.first, startedAt);
          await this.alarms.planBy(
            "save",
            Math.max(this.saveDueAt(nodeId), Date.now() + saveGapMs),
          );
        }
        if (this.needsCompaction.has(nodeId)) this.compactLoaded(nodeId);
      }
      return { ...version, value, sizeBytes: Number(upload.sizeBytes) };
    });
    return saved && { projectId, saved, unchanged: false };
  }

  // When autosave should save a dirty document.
  private saveDueAt(nodeId: string) {
    const unsaved = this.unsavedEdits.get(nodeId);
    const settledAt = unsaved
      ? Math.min(unsaved.last + saveIdleMs, unsaved.first + saveMaxWaitMs)
      : 0;
    return Math.max(settledAt, this.failedSaves.get(nodeId)?.retryAt ?? 0);
  }

  // Saves a dirty document soon once nobody has it open, instead of waiting
  // out the debounce. The alarm runs it, so failures retry as usual.
  private async saveWhenClosed(nodeId: string, closing?: WebSocket) {
    if (nodeId === scratchpadId || !this.row(nodeId)?.dirty) return;
    if (this.openSockets(nodeId).some((ws) => ws !== closing)) return;
    this.unsavedEdits.delete(nodeId);
    await this.alarms.planBy(
      "save",
      Math.max(Date.now(), this.saveDueAt(nodeId)),
    );
  }

  private async saveDirty() {
    const now = Date.now();
    const due = this.dirtyDocuments().filter(
      ({ node_id }) => this.saveDueAt(node_id) <= now,
    );
    await mapLimit(due, saveConcurrency, async (row) => {
      const nodeId = row.node_id;
      try {
        await this.save(nodeId);
      } catch (error) {
        console.error("Collaborative source flush failed", {
          projectId: row.project_id,
          nodeId,
          error,
        });
        const count = (this.failedSaves.get(nodeId)?.count ?? 0) + 1;
        this.failedSaves.set(nodeId, {
          count,
          retryAt:
            Date.now() +
            Math.min(saveRetryMs * 2 ** (count - 1), maxSaveRetryMs),
        });
        await this.enqueue(nodeId, () =>
          this.broadcast(nodeId, {
            type: "error",
            message: `Edits are retained in collaboration, but source saving failed. ${
              error instanceof Error ? error.message : "Retrying."
            }`,
          }),
        );
      }
    });
  }

  override async alarm() {
    const now = Date.now();
    const { alarms } = this;
    const run = async (
      duty: "save" | "access" | "compact",
      work: () => Promise<void>,
      next: () => number | null,
    ) => {
      if (!alarms.due(duty, now)) return;
      try {
        await work();
      } finally {
        alarms.done(duty, now);
        const at = next();
        if (at !== null) await alarms.planBy(duty, at);
      }
    };
    const results = await Promise.allSettled([
      run(
        "save",
        async () => {
          await this.compactPending();
          await this.saveDirty();
          await this.compactPending();
        },
        () => {
          const dirty = this.dirtyDocuments();
          return dirty.length
            ? Math.min(
                ...dirty.map(({ node_id }) =>
                  Math.max(Date.now() + saveGapMs, this.saveDueAt(node_id)),
                ),
              )
            : null;
        },
      ),
      run(
        "compact",
        () => this.compactPending(),
        () => null,
      ),
      run(
        "access",
        () => this.checkProject(),
        () => null,
      ),
    ]);
    await alarms.setNext();
    for (const result of results)
      if (result.status === "rejected")
        console.error("Collaboration alarm failed", { error: result.reason });
  }

  async saveSource(options: {
    data: v.InferOutput<typeof saveSourceSchema>;
    userId: string;
    name?: string;
  }) {
    const { data, userId } = options;
    const { projectId, nodeId } = data;
    const info = { projectId, nodeId };
    // Access may be revoked between the check and the document's turn.
    for (let applied = false; !applied;) {
      const generation = this.accessGeneration;
      const seen = this.version(nodeId);
      const { node, canWrite } = await this.withDb((db) =>
        collaborationAccess(db, projectId, nodeId, userId, { register: true }),
      );
      if (!canWrite) throw new Error("Viewers cannot edit documents");
      applied = await this.edit(nodeId, async () => {
        if (generation !== this.accessGeneration) return false;
        const doc = await this.document(info, { source: node, seen });
        const row = this.row(nodeId);
        if (!row || row.dirty || row.object_key !== data.expectedObjectKey)
          throw new Error(
            "File changed on the server. Recover your draft in the collaborative editor.",
          );
        const value = new TextDecoder("utf-8", {
          fatal: true,
          ignoreBOM: false,
        }).decode(decodeSource(data.content));
        const candidate = new Y.Doc();
        Y.applyUpdate(candidate, Y.encodeStateAsUpdate(doc));
        replaceText(candidate, value);
        const update = Y.encodeStateAsUpdate(
          candidate,
          Y.encodeStateVector(doc),
        );
        candidate.destroy();
        await this.apply(info, update);
        return true;
      });
    }
    const saved = await this.save(nodeId);
    if (!saved) throw new Error("File not found");
    return { objectKey: saved.objectKey, updatedAt: saved.updatedAt };
  }

  /**
   * Anchors a new comment to the one place `quote` appears in a file's live
   * text, as the editor anchors a selection. Callers check comment access.
   */
  async commentAnchor(options: {
    projectId: string;
    nodeId: string;
    userId: string;
    quote: string;
  }) {
    const { projectId, nodeId, userId, quote } = options;
    const info = { projectId, nodeId };
    const seen = this.version(nodeId);
    const { node } = await this.withDb((db) =>
      collaborationAccess(db, projectId, nodeId, userId),
    );
    return this.edit(nodeId, async () => {
      const text = (await this.document(info, { source: node, seen })).getText(
        "source",
      );
      const value = text.toString();
      const from = value.indexOf(quote);
      if (from === -1 || value.includes(quote, from + 1))
        throw new Error(
          "The quoted text must appear exactly once in the file. Quote a longer passage.",
        );
      return createCommentAnchor(text, from, from + quote.length);
    });
  }

  async readScratchpad(options: { projectId: string; userId: string }) {
    await this.withDb((db) =>
      scratchpadAccess(db, options.projectId, options.userId),
    );
    return this.edit(scratchpadId, async () =>
      // Reading a scratchpad nobody has opened must not create it.
      this.row(scratchpadId)
        ? (await this.document({ ...options, nodeId: scratchpadId }))
            .getText("source")
            .toString()
        : "",
    );
  }

  async gitAction(options: {
    projectId: string;
    user: { id: string; name: string; email: string };
    action: GitAction;
  }) {
    const readOnly =
      options.action.kind === "status" || options.action.kind === "diff";
    const result = await this.withSavedSources({
      projectId: options.projectId,
      userId: options.user.id,
      access: readOnly ? "read" : "write",
      run: async (db, exclusively) => {
        const { runGit } = await import("#/lib/git/actions");
        return runGit({
          db,
          bucket: this.env.SOURCES,
          exclusively,
          ...options,
        });
      },
    });
    if (!readOnly)
      await notifyProjectMetadataChanged(options.projectId, this.env.BUILDS);
    return result;
  }

  private async withSavedSources<T>(options: {
    projectId: string;
    userId: string;
    access: "read" | "write";
    run: (
      db: Db,
      exclusively: <R>(rewrite: () => Promise<R>) => Promise<R>,
    ) => Promise<T>;
  }) {
    const { projectId, userId, access } = options;
    await this.withDb(async (db) => {
      await db.transaction((tx) =>
        lockProject({ tx, projectId, userId, access }),
      );
      const nodes = await this.readNodes(db, projectId);
      await this.purge(projectId, nodes, db);
    });
    for (const { node_id } of this.dirtyDocuments()) await this.save(node_id);
    const exclusively = async <R>(rewrite: () => Promise<R>) => {
      const result = await this.pause(async () => {
        for (const { node_id } of this.dirtyDocuments())
          await this.saveNow(node_id);
        const result = await rewrite();
        const read = await this.withDb(async (db) => {
          const nodes = await this.readNodes(db, projectId);
          await this.purge(projectId, nodes, db);
          return nodes;
        });
        await this.reconcile(projectId, read.nodes);
        return result;
      });
      await this.sourcesChanged(projectId);
      return result;
    };
    return this.withDb((db) => options.run(db, exclusively));
  }

  // Runs in the document's queue.
  private async reconcileSource(
    info: DocumentInfo,
    doc: Y.Doc,
    node: SourceNode,
  ) {
    const { nodeId } = info;
    const row = this.row(nodeId);
    // A save in progress records its own version.
    if (!row || row.dirty || this.saving.has(nodeId)) return;
    if (row.object_key === node.objectKey) return;
    const object = node.objectKey
      ? await this.env.SOURCES.get(node.objectKey)
      : null;
    if (node.objectKey && !object) throw new Error("Saved source is missing");
    const value = object ? await object.text() : "";
    const vector = Y.encodeStateVector(doc);
    replaceText(doc, value);
    const update = Y.encodeStateAsUpdate(doc, vector);
    this.sizes.delete(doc);
    this.ctx.storage.transactionSync(() => {
      writeSnapshot(this.ctx.storage.sql, nodeId, Y.encodeStateAsUpdate(doc));
      deleteUpdates(this.ctx.storage.sql, nodeId);
      this.ctx.storage.sql.exec(
        "UPDATE documents SET object_key = ?, updated_at = ?, size_bytes = NULL WHERE node_id = ?",
        node.objectKey,
        node.updatedAt.getTime(),
        nodeId,
      );
    });
    this.journalStats.set(nodeId, { count: 0, bytes: 0 });
    this.needsCompaction.delete(nodeId);
    this.changed(nodeId);
    await this.broadcast(nodeId, { type: "update", update });
  }

  override async webSocketClose(ws: WebSocket, code: number, reason: string) {
    const info = this.info(ws);
    if (isMultiplex(info)) {
      this.ensureSocketDocsLoaded();
      const sessionDocs = this.sessionDocs.get(info.sessionId);
      const sessionAwareness = this.awarenessState.get(info.sessionId);
      const subs = sessionDocs
        ? [...sessionDocs.entries()].map(([nodeId, clientId]) => ({
            nodeId,
            clientId,
            clock: sessionAwareness?.get(nodeId)?.clock ?? 0,
          }))
        : [];
      this.ctx.storage.sql.exec(
        "DELETE FROM socket_docs WHERE session_id = ?",
        info.sessionId,
      );
      this.untrackSession(info.sessionId);
      await Promise.all(
        subs.map((sub) =>
          this.edit(sub.nodeId, async () => {
            const update = awarenessFrame(sub.clientId, sub.clock + 1, null);
            await this.broadcast(sub.nodeId, { type: "awareness", update }, ws);
          }),
        ),
      );
      await Promise.all(subs.map((sub) => this.saveWhenClosed(sub.nodeId, ws)));
      if (!isAnonymous(info.userId) && !this.present(ws).has(info.userId))
        this.broadcastPeople(ws, ws);
      ws.close(closeCode(code), reason);
      return;
    }
    await this.edit(info.nodeId, async () => {
      const current = this.info(ws);
      const awareness = isMultiplex(current) ? null : current.awareness;
      const update = awarenessFrame(
        info.clientId,
        (awareness?.clock ?? 0) + 1,
        null,
      );
      await this.broadcast(info.nodeId, { type: "awareness", update }, ws);
      await this.saveWhenClosed(info.nodeId, ws);
      if (!isAnonymous(info.userId) && !this.present(ws).has(info.userId))
        this.broadcastPeople(ws, ws);
      ws.close(closeCode(code), reason);
    });
  }

  override async webSocketError(ws: WebSocket) {
    await this.webSocketClose(ws, 1011, "Connection failed");
  }
}
