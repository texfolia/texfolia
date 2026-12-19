import type { SourceNode } from "./collaboration-sources";

export type DocumentInfo = { nodeId: string; projectId: string };
export type DocumentRow = {
  node_id: string;
  project_id: string;
  object_key: string | null;
  dirty: number;
  updated_at: number;
  size_bytes: number | null;
};
export type DocumentSave = {
  objectKey: string | null;
  updatedAt: number;
  clean: boolean;
  final: boolean;
  sizeBytes?: number;
};

export class DocumentStore {
  constructor(private readonly storage: DurableObjectStorage) {
    const { sql } = storage;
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
  }

  row(nodeId: string): DocumentRow | undefined {
    return this.storage.sql
      .exec<DocumentRow>(
        "SELECT node_id, project_id, object_key, dirty, updated_at, size_bytes FROM documents WHERE node_id = ?",
        nodeId,
      )
      .toArray()[0];
  }

  dirtyDocuments() {
    return this.storage.sql
      .exec<Pick<DocumentRow, "node_id" | "project_id">>(
        "SELECT node_id, project_id FROM documents WHERE dirty <> 0",
      )
      .toArray();
  }

  documentIds() {
    return this.storage.sql
      .exec<Pick<DocumentRow, "node_id">>("SELECT node_id FROM documents")
      .toArray()
      .map((row) => row.node_id);
  }

  snapshot(nodeId: string) {
    const { sql } = this.storage;
    const { snapshot } = sql
      .exec<{ snapshot: ArrayBuffer }>(
        "SELECT snapshot FROM documents WHERE node_id = ?",
        nodeId,
      )
      .one();
    return readSnapshot(sql, nodeId, snapshot);
  }

  insertDocument(
    info: DocumentInfo,
    objectKey: string | null,
    snapshot: Uint8Array,
  ) {
    this.storage.transactionSync(() => {
      this.storage.sql.exec(
        "INSERT INTO documents (node_id, project_id, snapshot, object_key) VALUES (?, ?, ?, ?)",
        info.nodeId,
        info.projectId,
        new Uint8Array(),
        objectKey,
      );
      writeSnapshot(this.storage.sql, info.nodeId, snapshot);
    });
  }

  removeDocument(nodeId: string) {
    this.storage.transactionSync(() => {
      const { sql } = this.storage;
      deleteUpdates(sql, nodeId);
      sql.exec("DELETE FROM snapshot_chunks WHERE node_id = ?", nodeId);
      sql.exec("DELETE FROM saves WHERE node_id = ?", nodeId);
      sql.exec("DELETE FROM documents WHERE node_id = ?", nodeId);
    });
  }

  replaceSnapshot(nodeId: string, snapshot: Uint8Array, source?: SourceNode) {
    this.storage.transactionSync(() => {
      const { sql } = this.storage;
      writeSnapshot(sql, nodeId, snapshot);
      deleteUpdates(sql, nodeId);
      if (source)
        sql.exec(
          "UPDATE documents SET object_key = ?, updated_at = ?, size_bytes = NULL WHERE node_id = ?",
          source.objectKey,
          source.updatedAt.getTime(),
          nodeId,
        );
    });
  }

  unfinishedSaves(nodeId: string): (string | null)[] {
    return this.storage.sql
      .exec<{ object_key: string }>(
        "SELECT object_key FROM saves WHERE node_id = ?",
        nodeId,
      )
      .toArray()
      .map((row) => row.object_key);
  }

  beginSave(nodeId: string, objectKey: string) {
    const row = this.row(nodeId);
    if (!row) return null;
    const expectedObjectKeys = [
      row.object_key,
      ...this.unfinishedSaves(nodeId),
    ];
    // Once this commits, a lost answer must not look like a foreign change.
    this.storage.sql.exec(
      "INSERT OR IGNORE INTO saves VALUES (?, ?)",
      nodeId,
      objectKey,
    );
    return expectedObjectKeys;
  }

  recordSave(nodeId: string, saved: DocumentSave) {
    this.storage.transactionSync(() => {
      const { sql } = this.storage;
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
  }

  cleanSources(savedIds: ReadonlySet<string>) {
    return this.storage.sql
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
  }
}

const chunkBytes = 1024 * 1024;

export function initializeChunks(sql: SqlStorage) {
  sql.exec(
    "CREATE TABLE IF NOT EXISTS snapshot_chunks (node_id TEXT, part INTEGER, data BLOB NOT NULL, PRIMARY KEY (node_id, part))",
  );
  sql.exec(
    "CREATE TABLE IF NOT EXISTS update_chunks (update_id INTEGER, part INTEGER, data BLOB NOT NULL, PRIMARY KEY (update_id, part))",
  );
}

function joinChunks(head: ArrayBuffer, rest: Iterable<{ data: ArrayBuffer }>) {
  const first = new Uint8Array(head);
  const tail = Array.from(rest, (row) => new Uint8Array(row.data));
  if (tail.length === 0) return first;
  const chunks = [first, ...tail];
  const bytes = new Uint8Array(
    chunks.reduce((length, chunk) => length + chunk.length, 0),
  );
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

export function readSnapshot(
  sql: SqlStorage,
  nodeId: string,
  head: ArrayBuffer,
) {
  // `writeSnapshot` writes overflow chunks only behind a full head, and the
  // documents table keeps no total, so a short head needs no chunk query.
  if (head.byteLength < chunkBytes) return new Uint8Array(head);
  return joinChunks(
    head,
    sql.exec<{ data: ArrayBuffer }>(
      "SELECT data FROM snapshot_chunks WHERE node_id = ? ORDER BY part",
      nodeId,
    ),
  );
}

export function writeSnapshot(
  sql: SqlStorage,
  nodeId: string,
  bytes: Uint8Array,
) {
  sql.exec(
    "UPDATE documents SET snapshot = ? WHERE node_id = ?",
    bytes.subarray(0, chunkBytes),
    nodeId,
  );
  sql.exec("DELETE FROM snapshot_chunks WHERE node_id = ?", nodeId);
  for (let offset = chunkBytes; offset < bytes.length; offset += chunkBytes)
    sql.exec(
      "INSERT INTO snapshot_chunks (node_id, part, data) VALUES (?, ?, ?)",
      nodeId,
      offset / chunkBytes,
      bytes.subarray(offset, offset + chunkBytes),
    );
}

export function appendUpdate(
  sql: SqlStorage,
  nodeId: string,
  bytes: Uint8Array,
  markDirty = false,
) {
  const { id } = sql
    .exec<{ id: number }>(
      "INSERT INTO updates (node_id, data, bytes) VALUES (?, ?, ?) RETURNING id",
      nodeId,
      bytes.subarray(0, chunkBytes),
      bytes.length,
    )
    .one();
  for (let offset = chunkBytes; offset < bytes.length; offset += chunkBytes)
    sql.exec(
      "INSERT INTO update_chunks (update_id, part, data) VALUES (?, ?, ?)",
      id,
      offset / chunkBytes,
      bytes.subarray(offset, offset + chunkBytes),
    );
  if (markDirty)
    sql.exec("UPDATE documents SET dirty = 1 WHERE node_id = ?", nodeId);
}

export function* readUpdates(sql: SqlStorage, nodeId: string) {
  for (const update of sql.exec<{
    id: number;
    data: ArrayBuffer;
    bytes: number;
  }>(
    "SELECT id, data, bytes FROM updates WHERE node_id = ? ORDER BY id",
    nodeId,
  ))
    // Only an update larger than its head has overflow chunks.
    yield update.bytes <= update.data.byteLength
      ? new Uint8Array(update.data)
      : joinChunks(
          update.data,
          sql.exec<{ data: ArrayBuffer }>(
            "SELECT data FROM update_chunks WHERE update_id = ? ORDER BY part",
            update.id,
          ),
        );
}

function deleteUpdates(sql: SqlStorage, nodeId: string) {
  sql.exec(
    "DELETE FROM update_chunks WHERE update_id IN (SELECT id FROM updates WHERE node_id = ?)",
    nodeId,
  );
  sql.exec("DELETE FROM updates WHERE node_id = ?", nodeId);
}
