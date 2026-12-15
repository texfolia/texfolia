import { and, eq, isNull } from "drizzle-orm";
import {
  Server,
  type Connection,
  type ConnectionContext,
  type WSMessage,
} from "partyserver";
import * as v from "valibot";
import * as Y from "yjs";

import { createDb, type Db } from "~/db";
import { project, collaborationRoom, projectNode } from "~/db/schema";
import {
  buildsFor,
  invalidateSourceBuild,
  type MetadataSourceUpdate,
  notifyProjectMetadataChanged,
} from "~/features/builds/client";
import type { CompileResult } from "~/features/builds/compile-request";
import type { SavedSource } from "~/features/builds/source-tree";
import { formatChanges } from "~/features/editor/latex/format-changes";
import type { GitAction } from "~/features/git/schema";
import {
  lockProject,
  lockProjectReaders,
  shareLinkIdOf,
} from "~/features/projects/access";
import { liveAccessMs } from "~/features/projects/roles";
import { DutyAlarm } from "~/lib/duty-alarm";
import { mapLimit } from "~/lib/map-limit";
import {
  decodeSource,
  hashSource,
  type saveSourceSchema,
  sourceHashFromKey,
} from "~/lib/storage";
import { withBuckets } from "~/lib/storage/buckets";
import { deletePrefix, prepareSourceBytes } from "~/lib/storage/server";

import { FileServer } from "./file-server";
import {
  type CompileMessage,
  type CompileReply,
  decodeCompileMessage,
  documentIdSchema,
  encodeCompileReply,
  maxNameLength,
  type FileMessage,
  fileRequest,
  type ProjectEventDelivery,
  projectEventsRequest,
} from "./protocol";
import {
  collaborationAccess,
  persistMergedSource,
  projectCollaborationAccess,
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

const attachmentSchema = v.object({
  file: v.optional(
    v.object({ nodeId: documentIdSchema, clientId: v.number() }),
  ),
  projectId: v.pipe(v.string(), v.uuid()),
  userId: v.string(),
  name: v.pipe(
    v.string(),
    v.transform((name) => name.slice(0, maxNameLength)),
  ),
  // Set once the tab asks for the project's events.
  events: v.optional(v.literal(true)),
});
type Attachment = v.InferOutput<typeof attachmentSchema>;
type DocumentInfo = { nodeId: string; projectId: string };
type Tab = Connection<Attachment>;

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
// Autosave waits for typing to pause, but no longer than the max wait, so a
// burst of typing writes one source object rather than one every few seconds.
// Explicit saves, compiles and the last viewer leaving save at once.
const saveIdleMs = 5000;
const saveMaxWaitMs = 30_000;
// The least time between save alarms, so a stuck document cannot spin them.
const saveGapMs = 1000;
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
// The queue for project events, which keeps them in the order sent.
const eventsQueue = "events";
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
// flushes collaborative sources. It owns the project's tab sockets, so it also
// passes the project's build and file events to them. Work on one
// document runs in that document's queue, so documents never wait for each
// other. Saving a document and checking access happen outside the queues.
export class ProjectCollaboration extends Server<Env> {
  static override options = { hibernate: true };
  private async sourcesChanged(
    projectId: string,
    source?: MetadataSourceUpdate,
  ) {
    await Promise.all([
      invalidateSourceBuild(projectId, this.env.BUILDS),
      notifyProjectMetadataChanged(projectId, this.env.BUILDS, source),
    ]);
  }

  private documents = new Map<string, FileServer>();
  private usedAt = new Map<string, number>();
  private activity = new WeakMap<Tab, number>();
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
  // Whose access changed since the access duty last ran, for `announceAccess`.
  private accessChanged: Set<string> | "all" | null = null;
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

  private openSockets(nodeId?: string) {
    return [...this.getConnections<Attachment>(nodeId)].filter(
      (ws) =>
        ws.readyState === WebSocket.OPEN &&
        ws.state &&
        (!nodeId || ws.state.file?.nodeId === nodeId),
    );
  }

  private openFiles() {
    return this.openSockets().flatMap((ws) =>
      ws.state?.file ? [ws.state.file.nodeId] : [],
    );
  }

  private info(ws: Tab): Attachment {
    if (!ws.state) throw new Error("Missing collaboration session");
    return ws.state;
  }

  private version(nodeId: string) {
    return this.versions.get(nodeId) ?? 0;
  }

  private changed(nodeId: string) {
    this.versions.set(nodeId, this.version(nodeId) + 1);
  }

  // Drops a document from memory. Storage has all of it.
  private unload(nodeId: string) {
    this.documents.get(nodeId)?.document.destroy();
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
    for (const ws of this.openSockets(nodeId)) ws.close(4004, "File removed");
    this.ctx.storage.transactionSync(() => {
      const { sql } = this.ctx.storage;
      deleteUpdates(sql, nodeId);
      sql.exec("DELETE FROM snapshot_chunks WHERE node_id = ?", nodeId);
      sql.exec("DELETE FROM saves WHERE node_id = ?", nodeId);
      sql.exec("DELETE FROM documents WHERE node_id = ?", nodeId);
    });
  }

  // Every document this room stores or has open.
  private knownDocuments() {
    return new Set([
      ...this.ctx.storage.sql
        .exec<Pick<DocumentRow, "node_id">>("SELECT node_id FROM documents")
        .toArray()
        .map((row) => row.node_id),
      ...this.openFiles(),
    ]);
  }

  // The project's text files. A project in the trash keeps its documents, whose
  // CRDT identities offline edits depend on. Its sockets close when
  // access is verified.
  private async readNodes(db: Db, projectId: string) {
    const known = this.knownDocuments();
    const seen = new Map([...known].map((id) => [id, this.version(id)]));
    const rows = await db
      .select({
        id: projectNode.id,
        objectKey: projectNode.objectKey,
        updatedAt: projectNode.updatedAt,
        pendingCleanupAt: collaborationRoom.pendingCleanupAt,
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
      .leftJoin(collaborationRoom, eq(collaborationRoom.projectId, project.id))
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
      pendingCleanupAt: rows[0]?.pendingCleanupAt ?? null,
      // Files created since are left alone.
      removed: [...known].filter((id) => !nodes.has(id)),
      nodes,
    };
  }

  // Removes the documents of deleted files.
  private async purge(
    projectId: string,
    read: Awaited<ReturnType<ProjectCollaboration["readNodes"]>>,
    existingDb?: Db,
  ) {
    if (read.projectDeleted)
      for (const ws of this.openSockets()) ws.close(1008, "Project deleted");
    for (const nodeId of read.removed)
      await this.enqueue(nodeId, async () => this.removeDocument(nodeId));
    const { pendingCleanupAt } = read;
    if (pendingCleanupAt) {
      const clear = (db: Db) =>
        db
          .update(collaborationRoom)
          .set({ pendingCleanupAt: null })
          .where(
            and(
              eq(collaborationRoom.projectId, projectId),
              eq(collaborationRoom.pendingCleanupAt, pendingCleanupAt),
            ),
          );
      if (existingDb) await clear(existingDb);
      else await this.withDb(clear);
    }
  }

  // Brings documents that are open, or in memory, up to date with sources written
  // outside collaboration. The others are when they load.
  private async reconcile(projectId: string, nodes: Map<string, ReadNode>) {
    const open = new Set([...this.documents.keys(), ...this.openFiles()]);
    for (const nodeId of open) {
      const node = nodes.get(nodeId);
      const row = node && this.row(nodeId);
      if (row && !row.dirty && row.object_key !== node.source.objectKey)
        await this.enqueue(nodeId, () =>
          this.fileServer({ nodeId, projectId }, node),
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
    const server = new FileServer(this.ctx, this.env);
    const doc = server.document;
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
    return this.keep(nodeId, server);
  }

  private keep(nodeId: string, server: FileServer) {
    this.documents.set(nodeId, server);
    this.usedAt.set(nodeId, Date.now());
    return server;
  }

  private insertDocument(
    info: DocumentInfo,
    server: FileServer,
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
        Y.encodeStateAsUpdate(server.document),
      );
    });
    this.journalStats.set(info.nodeId, { count: 0, bytes: 0 });
    this.needsCompaction.delete(info.nodeId);
    this.dirty.delete(info.nodeId);
    this.changed(info.nodeId);
    return this.keep(info.nodeId, server);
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

  private async fileServer(info: DocumentInfo, read?: ReadNode) {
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
    const source = node ?? (await this.readSourceNode(projectId, nodeId));
    const row = this.row(nodeId);
    if (!row) {
      const object = source.objectKey
        ? await this.env.SOURCES.get(source.objectKey)
        : null;
      if (source.objectKey && !object)
        throw new Error("Saved source is missing from storage");
      const server = new FileServer(this.ctx, this.env);
      const doc = server.document;
      doc.getText("source").insert(0, object ? await object.text() : "");
      return this.insertDocument(info, server, source.objectKey);
    }
    const server = this.load(nodeId);
    try {
      if (row.dirty && source.objectKey !== row.object_key)
        await this.recover(row, server.document, source);
      await this.reconcileSource(info, server, source);
    } catch (error) {
      this.unload(nodeId);
      throw error;
    }
    return server;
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
  private async verify(sockets: readonly Tab[]) {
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
  // nothing and tells the others' tabs to reload what they may do.
  async invalidateAccess(userIds?: string[]) {
    this.accessGeneration++;
    if (userIds) for (const userId of userIds) this.access.delete(userId);
    else this.access.clear();
    if (!this.openSockets().length) return;
    if (!userIds) this.accessChanged = "all";
    else if (this.accessChanged !== "all") {
      this.accessChanged ??= new Set();
      for (const userId of userIds) this.accessChanged.add(userId);
    }
    // An alarm running now forgets duties planned until it started.
    await this.alarms.plan("access", Date.now() + 1);
  }

  // Verifies everyone connected, which closes sockets of people whose revocation
  // this room missed, and catches up with files changed or deleted elsewhere.
  private async checkProject() {
    this.releaseIdle();
    const changed = this.accessChanged;
    this.accessChanged = null;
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
    if (changed) this.ctx.waitUntil(this.announceAccess(project, changed));
    if (read) await this.reconcile(project, read.nodes);
  }

  // Tells the tabs of people who kept access after a change that the project
  // changed, so they reload what they may do in it.
  private async announceAccess(
    projectId: string,
    changed: Set<string> | "all",
  ) {
    const connected = new Set(
      this.openSockets().map((ws) => this.info(ws).userId),
    );
    const userIds =
      changed === "all"
        ? undefined
        : [...changed].filter((userId) => connected.has(userId));
    if (userIds?.length === 0) return;
    try {
      await (
        await buildsFor(projectId, this.env.BUILDS)
      ).notifyAccessChanged(projectId, userIds);
    } catch (error) {
      console.error("Access change notification failed", { projectId, error });
    }
  }

  /**
   * Sends events from the project's builds to the tabs that listen for them,
   * in the order they arrive. Only tabs whose user may still read the project
   * receive them.
   */
  async publishEvents(events: ProjectEventDelivery[]) {
    this.ctx.waitUntil(
      this.enqueue(eventsQueue, () => this.deliverEvents(events)).catch(
        (error: unknown) => console.error("Project events failed", { error }),
      ),
    );
  }

  private async deliverEvents(
    events: readonly ProjectEventDelivery[],
    to = this.openSockets().filter((ws) => this.info(ws).events),
  ) {
    const recipients = events.map(({ userIds, signedIn }) =>
      to.filter((ws) => {
        const { userId } = this.info(ws);
        if (userIds && !userIds.includes(userId)) return false;
        return !(signedIn && isAnonymous(userId));
      }),
    );
    const all = [...new Set(recipients.flat())];
    if (!all.length) return;
    await this.verify(all);
    events.forEach(({ frame }, index) => {
      for (const ws of recipients[index] ?? [])
        if (ws.readyState === WebSocket.OPEN)
          try {
            ws.send(frame);
          } catch {
            // The socket closed first. Its tab asks again when it reconnects.
          }
    });
  }

  // Subscribes a tab to the project's events and sends it the current build
  // and file versions, which it asks for whenever it starts listening. Later
  // events may overtake these; tabs keep the newest.
  private async sendOpeningEvents(ws: Tab, info: Attachment) {
    const { projectId } = info;
    if (!info.events) {
      // Kept with the socket, so it survives hibernation.
      ws.setState({ ...info, events: true });
    }
    let events: ProjectEventDelivery[];
    try {
      events = await (
        await buildsFor(projectId, this.env.BUILDS)
      ).openingEvents(projectId);
    } catch (error) {
      console.error("Project opening events failed", { projectId, error });
      return;
    }
    await this.enqueue(eventsQueue, () => this.deliverEvents(events, [ws]));
  }

  private async notify(tabs: Tab[], message: FileMessage) {
    await this.verify(tabs);
    const frame = `__YPS:${JSON.stringify(message)}`;
    for (const tab of tabs)
      if (tab.readyState === WebSocket.OPEN) tab.send(frame);
  }

  private present(except?: Tab) {
    const users = new Map<
      string,
      { info: Attachment; nodeId: string; at: number }
    >();
    for (const ws of this.openSockets()) {
      const info = this.info(ws);
      if (ws === except || !info.file || isAnonymous(info.userId)) continue;
      const at = this.activity.get(ws) ?? 0;
      if (at >= (users.get(info.userId)?.at ?? 0))
        users.set(info.userId, { info, nodeId: info.file.nodeId, at });
    }
    return users;
  }

  private broadcastPeople(closing?: Tab) {
    this.ctx.waitUntil(
      this.enqueue(peopleQueue, async () => {
        const tabs = this.openSockets().filter(
          (ws) =>
            ws !== closing &&
            ws.state?.file &&
            !isAnonymous(this.info(ws).userId),
        );
        const message: FileMessage = {
          type: "people",
          people: [...this.present(closing).values()].map(
            ({ info, nodeId }) => ({ ...this.user(info), nodeId }),
          ),
        };
        await this.notify(tabs, message);
      }),
    );
  }

  override async fetch(request: Request) {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
      return new Response("WebSocket required", { status: 426 });
    const info = this.session(request);
    const { projectId, userId } = info;
    const started = { generation: this.accessGeneration, at: Date.now() };
    let canWrite: boolean;
    try {
      ({ canWrite } = await this.withDb((db) =>
        projectCollaborationAccess(db, projectId, userId, { register: true }),
      ));
    } catch (error) {
      if (error instanceof Error && error.message === "Project not found")
        return new Response("Project not found", { status: 404 });
      throw error;
    }
    this.remember([[userId, { canWrite }]], started);
    // Access may have been revoked since the check.
    if (!this.verified(userId)) await this.checkAccess(projectId, [userId]);
    if (!this.verified(userId))
      return new Response("Project not found", { status: 404 });
    return super.fetch(
      new Request("https://collaboration.internal/", {
        headers: request.headers,
      }),
    );
  }

  override getConnectionTags(_ws: Connection, { request }: ConnectionContext) {
    const info = this.session(request);
    return info.file ? [info.file.nodeId] : [];
  }

  private session(request: Request) {
    return v.parse(
      attachmentSchema,
      JSON.parse(request.headers.get("X-Collaboration-Session") ?? "null"),
    );
  }

  override async onConnect(ws: Tab, context: ConnectionContext) {
    const info = this.session(context.request);
    ws.setState(info);
    const { file, projectId, userId } = info;
    if (!file) return;
    const { nodeId } = file;
    try {
      await this.edit(nodeId, async () => {
        const server = await this.fileServer({ nodeId, projectId });
        await server.start();
        await this.verify([ws]);
        const access = this.verified(userId);
        if (!access || ws.readyState !== WebSocket.OPEN) return;
        // Guests request the current text but never exchange awareness.
        if (!isAnonymous(userId)) {
          await server.onConnect(ws, context);
          this.broadcastPeople();
        }
      });
    } catch (error) {
      await this.reportError(ws, error);
      if (error instanceof Error && error.message === "File not found")
        ws.close(4004, "File removed");
      else ws.close(1011, "File unavailable");
    }
  }

  private async peers(nodeId: string, except?: Tab, presence = false) {
    const peers = this.openSockets(nodeId).filter(
      (ws) => ws !== except && !(presence && isAnonymous(this.info(ws).userId)),
    );
    await this.verify(peers);
    return peers.filter((ws) => ws.readyState === WebSocket.OPEN);
  }

  // Runs in the document's queue. `from` already has the edit, so it isn't sent back.
  private async apply(
    nodeId: string,
    server: FileServer,
    bytes: Uint8Array,
    from?: Tab,
  ) {
    const markDirty = !this.dirty.has(nodeId);
    await server.start();
    const peers = await this.peers(nodeId, from);
    if (from && !this.verified(this.info(from).userId)?.canWrite)
      throw new Error("Viewers cannot edit documents");
    try {
      this.ctx.storage.transactionSync(() => {
        appendUpdate(this.ctx.storage.sql, nodeId, bytes);
        if (markDirty)
          this.ctx.storage.sql.exec(
            "UPDATE documents SET dirty = 1 WHERE node_id = ?",
            nodeId,
          );
        server.deliverTo(peers, () => server.applyUpdate(bytes, from));
      });
      if (markDirty) this.dirty.add(nodeId);
    } catch (error) {
      // Reload from storage so the room never holds an unpersisted update.
      this.unload(nodeId);
      throw error;
    }
    this.edits.set(nodeId, (this.edits.get(nodeId) ?? 0) + 1);
    const stats = this.journalStats.get(nodeId) ?? { count: 0, bytes: 0 };
    stats.count += 1;
    stats.bytes += bytes.byteLength;
    this.journalStats.set(nodeId, stats);
    const shouldCompact =
      stats.count >= compactUpdateCount || stats.bytes >= compactUpdateBytes;
    if (shouldCompact) this.needsCompaction.add(nodeId);
    const now = Date.now();
    const unsaved = this.unsavedEdits.get(nodeId);
    if (unsaved) unsaved.last = now;
    else this.unsavedEdits.set(nodeId, { first: now, last: now });
    // Moves only earlier, so a keystroke rarely touches the alarm.
    await this.alarms.planBy("save", this.saveDueAt(nodeId));
  }

  private compactLoaded(nodeId: string) {
    if (!this.needsCompaction.has(nodeId)) return;
    const row = this.row(nodeId);
    if (!row) {
      this.needsCompaction.delete(nodeId);
      return;
    }
    const server = this.documents.get(nodeId) ?? this.load(nodeId);
    const snapshot = Y.encodeStateAsUpdate(server.document);
    this.ctx.storage.transactionSync(() => {
      writeSnapshot(this.ctx.storage.sql, nodeId, snapshot);
      deleteUpdates(this.ctx.storage.sql, nodeId);
    });
    server.recordCompaction(snapshot.byteLength);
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

  override async onMessage(ws: Tab, message: WSMessage) {
    const info = this.info(ws);
    const { file, userId, projectId } = info;
    if (!file) {
      if (message === projectEventsRequest)
        return this.sendOpeningEvents(ws, info);
      const compile = decodeCompileMessage(message);
      if (compile) return this.compile(ws, info, compile);
      ws.close(1003, "Invalid project message");
      return;
    }
    const { nodeId, clientId } = file;
    let id: string | undefined;
    try {
      const data = fileRequest(message);
      if (data.type === "save") id = data.id;
      await this.edit(nodeId, async () => {
        await this.verify([ws]);
        if (ws.readyState !== WebSocket.OPEN) return;
        const server = await this.fileServer({ nodeId, projectId });
        await server.start();
        const access = this.verified(userId);
        if (!access) throw new Error("Project not found");
        if (data.type === "sync") {
          const row = this.row(nodeId);
          server.notify(ws, {
            type: "access",
            canWrite: access.canWrite,
            dirty: Boolean(row?.dirty),
            objectKey: row?.object_key ?? null,
            user: this.user(info),
          });
          server.handleMessage(ws, data.bytes);
          return;
        }
        if (data.type === "awareness") {
          if (isAnonymous(userId)) return;
          const peers = await this.peers(nodeId, ws, true);
          const previous = this.present().get(userId)?.nodeId;
          server.deliverTo(peers, () => {
            if (!server.cursor(ws, data.update, clientId, this.user(info)))
              return;
            this.activity.set(ws, Date.now());
            if (previous !== nodeId) this.broadcastPeople();
          });
          return;
        }
        if (
          data.type === "update" &&
          data.handshake &&
          (!access.canWrite || !server.hasChanges(data.update))
        )
          return;
        if (!access.canWrite) throw new Error("Viewers cannot edit documents");
        if (data.type === "update")
          await this.apply(nodeId, server, data.update, ws);
      });
      if (!id || ws.readyState !== WebSocket.OPEN) return;
      const saved = await this.save(nodeId);
      if (!saved) throw new Error("File not found");
      await this.notify([ws], { type: "saved", id, ...saved });
    } catch (error) {
      await this.reportError(ws, error, id);
    }
  }

  // Include collaborators' pending edits before submitting the build.
  private async compile(ws: Tab, info: Attachment, message: CompileMessage) {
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
    // Wait for edits already accepted by the project.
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
        "SELECT node_id, object_key, updated_at, size_bytes FROM documents WHERE dirty = 0",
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

  private reportError(ws: Tab, error: unknown, id?: string) {
    return this.notify([ws], {
      type: "error",
      message: error instanceof Error ? error.message : "Collaboration failed",
      ...(id ? { id } : {}),
    });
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
      const server = this.documents.get(nodeId) ?? this.load(nodeId);
      const value = server.document.getText("source").toString();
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
  private async saveWhenClosed(nodeId: string, closing?: Tab) {
    if (!this.row(nodeId)?.dirty) return;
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
          this.notify(this.openSockets(nodeId), {
            type: "error",
            message: `Edits are retained in collaboration, but source saving failed. ${
              error instanceof Error ? error.message : "Retrying."
            }`,
          }),
        );
      }
    });
  }

  override async onAlarm() {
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
        const server = await this.fileServer(info, {
          source: node,
          seen,
        });
        const row = this.row(nodeId);
        if (!row || row.dirty || row.object_key !== data.expectedObjectKey)
          throw new Error(
            "File changed on the server. Recover your draft in the collaborative editor.",
          );
        const value = new TextDecoder("utf-8", {
          fatal: true,
          ignoreBOM: false,
        }).decode(decodeSource(data.content));
        const doc = server.document;
        const candidate = new Y.Doc();
        Y.applyUpdate(candidate, Y.encodeStateAsUpdate(doc));
        replaceText(candidate, value);
        const update = Y.encodeStateAsUpdate(
          candidate,
          Y.encodeStateVector(doc),
        );
        candidate.destroy();
        await this.apply(nodeId, server, update);
        return true;
      });
    }
    const saved = await this.save(nodeId);
    if (!saved) throw new Error("File not found");
    return { objectKey: saved.objectKey, updatedAt: saved.updatedAt };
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
        const { runGit } = await import("~/features/git/actions");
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
    server: FileServer,
    node: SourceNode,
  ) {
    const doc = server.document;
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
    await server.start();
    const peers = await this.peers(nodeId);
    server.deliverTo(peers, () => replaceText(doc, value));
    server.resetUsage();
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
  }

  override async onClose(ws: Tab) {
    const { file, userId } = this.info(ws);
    if (!file) return;
    const { nodeId } = file;
    await this.edit(nodeId, async () => {
      const server = this.documents.get(nodeId);
      if (server && !isAnonymous(userId)) {
        const peers = await this.peers(nodeId, ws, true);
        server.deliverTo(peers, () => {
          void server.onClose(ws, 1000, "", true);
        });
      }
    });
    if (!isAnonymous(userId)) this.broadcastPeople(ws);
    await this.saveWhenClosed(nodeId, ws);
  }

  override onError(ws: Tab) {
    ws.close(1011, "Connection failed");
    return this.onClose(ws);
  }
}
