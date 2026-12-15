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

export function deleteUpdates(sql: SqlStorage, nodeId: string) {
  sql.exec(
    "DELETE FROM update_chunks WHERE update_id IN (SELECT id FROM updates WHERE node_id = ?)",
    nodeId,
  );
  sql.exec("DELETE FROM updates WHERE node_id = ?", nodeId);
}
