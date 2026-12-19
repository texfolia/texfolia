import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";

import {
  appendUpdate,
  initializeChunks,
  readSnapshot,
  readUpdates,
  writeSnapshot,
} from "~/data/collaboration-storage";

const chunk = 1024 * 1024;

// Durable Object SQL over bun:sqlite, logging every statement.
function sqlStorage() {
  const db = new Database(":memory:");
  const statements: string[] = [];
  const toBuffer = (value: unknown) =>
    value instanceof Uint8Array
      ? value.buffer.slice(
          value.byteOffset,
          value.byteOffset + value.byteLength,
        )
      : value;
  const sql = {
    exec(query: string, ...bindings: unknown[]) {
      statements.push(query);
      const rows = db
        .query(query)
        .all(...(bindings as never[]))
        .map((row) =>
          Object.fromEntries(
            Object.entries(row as object).map(([key, value]) => [
              key,
              toBuffer(value),
            ]),
          ),
        );
      return Object.assign(rows[Symbol.iterator](), {
        one: () => rows[0],
        toArray: () => rows,
      });
    },
  } as unknown as SqlStorage;
  sql.exec(
    "CREATE TABLE documents (node_id TEXT PRIMARY KEY, snapshot BLOB NOT NULL)",
  );
  sql.exec(
    "CREATE TABLE updates (id INTEGER PRIMARY KEY AUTOINCREMENT, node_id TEXT NOT NULL, data BLOB NOT NULL, bytes INTEGER NOT NULL)",
  );
  initializeChunks(sql);
  sql.exec("INSERT INTO documents VALUES ('a', x'')");
  return { sql, statements };
}

function bytes(length: number, seed: number) {
  return Uint8Array.from({ length }, (_, i) => (i * 31 + seed) % 251);
}

function head(sql: SqlStorage) {
  return sql
    .exec<{ snapshot: ArrayBuffer }>(
      "SELECT snapshot FROM documents WHERE node_id = 'a'",
    )
    .one().snapshot;
}

test("small updates and snapshots read without chunk queries", () => {
  const { sql, statements } = sqlStorage();
  const updates = [bytes(10, 1), bytes(chunk, 2), bytes(3, 3)];
  for (const update of updates) appendUpdate(sql, "a", update);
  writeSnapshot(sql, "a", bytes(100, 4));
  statements.length = 0;

  expect([...readUpdates(sql, "a")]).toEqual(updates);
  expect(readSnapshot(sql, "a", head(sql))).toEqual(bytes(100, 4));
  expect(statements.filter((query) => query.includes("_chunks"))).toEqual([]);
});

test("updates and snapshots over one chunk join their overflow", () => {
  const { sql, statements } = sqlStorage();
  const large = bytes(2 * chunk + 5, 5);
  appendUpdate(sql, "a", bytes(7, 6));
  appendUpdate(sql, "a", large);
  writeSnapshot(sql, "a", large);
  statements.length = 0;

  expect([...readUpdates(sql, "a")]).toEqual([bytes(7, 6), large]);
  expect(readSnapshot(sql, "a", head(sql))).toEqual(large);
  expect(statements.filter((query) => query.includes("_chunks"))).toHaveLength(
    2,
  );
});
