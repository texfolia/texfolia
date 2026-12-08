import { createDb } from "@texfolia/db";
import { userSettings } from "@texfolia/db/schema";
import { DurableObject } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import * as v from "valibot";
import * as Y from "yjs";

import {
  decodeMultiplexClientMessage,
  encodeMultiplexServerMessage,
  type MultiplexServerMessage,
} from "#/lib/collaboration/protocol";
import {
  appendUpdate,
  deleteUpdates,
  initializeChunks,
  readSnapshot,
  readUpdates,
  writeSnapshot,
} from "#/lib/collaboration/storage";
import {
  checkUpdate,
  measureUsage,
  type Usage,
} from "#/lib/collaboration/usage";

import {
  type AccountDocumentId,
  accountDocumentIds,
  accountSessionSchema,
  documentText,
  maxAccountDocumentBytes,
  savedDocument,
} from "./account-documents";

type AccountSession = v.InferOutput<typeof accountSessionSchema>;

const flushDelayMs = 2000;
// Updates kept before the document is folded into one snapshot.
const compactAfter = 200;
const userColor = "#2563eb";

/**
 * One user's settings.json and keybindings.json, as Yjs documents that every
 * tab and device of theirs edits together. It speaks the project rooms'
 * multiplexed protocol and stores updates the same way, in its own SQLite. A
 * valid version of each document is copied to `user_settings` after edits.
 */
export class AccountSettings extends DurableObject<Env> {
  private documents = new Map<AccountDocumentId, Y.Doc>();
  private loading = new Map<AccountDocumentId, Promise<Y.Doc>>();
  private sessions = new WeakMap<WebSocket, AccountSession>();
  private sizes = new WeakMap<Y.Doc, Usage>();
  private updateCounts = new Map<AccountDocumentId, number>();
  private alarmScheduled = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const { sql } = ctx.storage;
    sql.exec(`CREATE TABLE IF NOT EXISTS documents (
      node_id TEXT PRIMARY KEY, snapshot BLOB NOT NULL, dirty INTEGER NOT NULL DEFAULT 0)`);
    sql.exec(`CREATE TABLE IF NOT EXISTS updates (
      id INTEGER PRIMARY KEY AUTOINCREMENT, node_id TEXT NOT NULL, data BLOB NOT NULL, bytes INTEGER NOT NULL)`);
    sql.exec(
      "CREATE INDEX IF NOT EXISTS updates_by_node ON updates (node_id, id)",
    );
    sql.exec(
      "CREATE TABLE IF NOT EXISTS owner (id INTEGER PRIMARY KEY CHECK (id = 1), user_id TEXT NOT NULL)",
    );
    initializeChunks(sql);
    ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair("ping", "pong"),
    );
  }

  private owner() {
    return this.ctx.storage.sql
      .exec<{ user_id: string }>("SELECT user_id FROM owner WHERE id = 1")
      .toArray()[0]?.user_id;
  }

  private async withDb<T>(
    operation: (db: ReturnType<typeof createDb>) => Promise<T>,
  ) {
    const db = createDb(this.env.HYPERDRIVE.connectionString);
    try {
      return await operation(db);
    } finally {
      await db.$client.end();
    }
  }

  override async fetch(request: Request) {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
      return new Response("WebSocket required", { status: 426 });
    const info = v.parse(
      accountSessionSchema,
      JSON.parse(request.headers.get("X-Account-Session") ?? "null"),
    );
    const owner = this.owner();
    if (owner === undefined)
      this.ctx.storage.sql.exec(
        "INSERT INTO owner (id, user_id) VALUES (1, ?)",
        info.userId,
      );
    else if (owner !== info.userId)
      return new Response("Forbidden", { status: 403 });
    const pair = new WebSocketPair();
    pair[1].serializeAttachment(info);
    this.sessions.set(pair[1], info);
    this.ctx.acceptWebSocket(pair[1]);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  private session(ws: WebSocket): AccountSession {
    const cached = this.sessions.get(ws);
    if (cached) return cached;
    const parsed = v.parse(accountSessionSchema, ws.deserializeAttachment());
    this.sessions.set(ws, parsed);
    return parsed;
  }

  private send(ws: WebSocket, message: MultiplexServerMessage) {
    try {
      ws.send(encodeMultiplexServerMessage(message));
    } catch {
      // The socket closed.
    }
  }

  // Loads a document from storage, or starts it from the saved copy.
  private document(id: AccountDocumentId) {
    const loaded = this.documents.get(id);
    if (loaded) return Promise.resolve(loaded);
    let pending = this.loading.get(id);
    if (!pending) {
      pending = this.load(id).finally(() => this.loading.delete(id));
      this.loading.set(id, pending);
    }
    return pending;
  }

  private async load(id: AccountDocumentId) {
    const { sql } = this.ctx.storage;
    const doc = new Y.Doc();
    const row = sql
      .exec<{ snapshot: ArrayBuffer }>(
        "SELECT snapshot FROM documents WHERE node_id = ?",
        id,
      )
      .toArray()[0];
    if (row) {
      let count = 0;
      doc.transact(() => {
        Y.applyUpdate(doc, readSnapshot(sql, id, row.snapshot));
        for (const update of readUpdates(sql, id)) {
          Y.applyUpdate(doc, update);
          count++;
        }
      });
      this.updateCounts.set(id, count);
    } else {
      const owner = this.owner();
      const saved = owner
        ? await this.withDb(async (db) => {
            const [row] = await db
              .select({
                settings: userSettings.settings,
                keybindings: userSettings.keybindings,
              })
              .from(userSettings)
              .where(eq(userSettings.userId, owner));
            return row;
          })
        : undefined;
      // Another load may have stored the document while this one waited.
      const stored = this.documents.get(id);
      if (stored) return stored;
      doc.getText("source").insert(0, documentText(saved?.[id] ?? {}));
      sql.exec(
        "INSERT INTO documents (node_id, snapshot) VALUES (?, ?)",
        id,
        new Uint8Array(),
      );
      writeSnapshot(sql, id, Y.encodeStateAsUpdate(doc));
      this.updateCounts.set(id, 0);
    }
    this.documents.set(id, doc);
    return doc;
  }

  override async webSocketMessage(
    ws: WebSocket,
    message: string | ArrayBuffer,
  ) {
    const info = this.session(ws);
    let nodeId: string | undefined;
    try {
      const data = decodeMultiplexClientMessage(message);
      nodeId = data.nodeId;
      const id = v.parse(v.picklist(accountDocumentIds), data.nodeId);
      if (data.type === "close" || data.type === "awareness") return;
      const doc = await this.document(id);
      switch (data.type) {
        case "sync":
          this.send(ws, {
            type: "sync",
            nodeId: id,
            update: Y.encodeStateAsUpdate(doc, data.vector),
            vector: Y.encodeStateVector(doc),
            dirty: false,
            objectKey: null,
            canWrite: true,
            user: { name: info.name, color: userColor },
          });
          break;
        case "update":
          await this.apply(ws, id, doc, data.update);
          break;
        case "save":
          await this.flushDocuments([id]);
          this.send(ws, {
            type: "saved",
            nodeId: id,
            id: data.id,
            value: doc.getText("source").toString(),
            objectKey: null,
            updatedAt: Date.now(),
          });
          break;
      }
    } catch (error) {
      this.send(ws, {
        type: "error",
        ...(nodeId && { nodeId }),
        message:
          error instanceof Error ? error.message : "Could not sync settings.",
      });
    }
  }

  private async apply(
    from: WebSocket,
    id: AccountDocumentId,
    doc: Y.Doc,
    update: Uint8Array,
  ) {
    const usage = checkUpdate(
      doc,
      this.sizes.get(doc) ?? measureUsage(doc),
      update,
      {
        maxTextBytes: maxAccountDocumentBytes,
        maxHistoryBytes: maxAccountDocumentBytes,
        errorMessage: `${id}.json is too large.`,
      },
    );
    Y.applyUpdate(doc, update);
    this.sizes.set(doc, usage);
    const { sql } = this.ctx.storage;
    this.ctx.storage.transactionSync(() => {
      appendUpdate(sql, id, update);
      sql.exec("UPDATE documents SET dirty = 1 WHERE node_id = ?", id);
    });
    this.updateCounts.set(id, (this.updateCounts.get(id) ?? 0) + 1);
    for (const ws of this.ctx.getWebSockets())
      if (ws !== from && ws.readyState === WebSocket.OPEN)
        this.send(ws, { type: "update", nodeId: id, update });
    if (!this.alarmScheduled) {
      if ((await this.ctx.storage.getAlarm()) === null)
        await this.ctx.storage.setAlarm(Date.now() + flushDelayMs);
      this.alarmScheduled = true;
    }
  }

  // Copies dirty valid documents to Postgres in one shared DB connection and
  // folds long update journals into snapshots.
  private async flushDocuments(ids: readonly AccountDocumentId[]) {
    const { sql } = this.ctx.storage;
    const dirtyRows = sql
      .exec<{ node_id: string }>(
        "SELECT node_id FROM documents WHERE dirty <> 0",
      )
      .toArray();
    const dirtySet = new Set(dirtyRows.map((row) => row.node_id));
    const pending = ids.filter(
      (id) =>
        dirtySet.has(id) || (this.updateCounts.get(id) ?? 0) >= compactAfter,
    );
    if (!pending.length) return;

    const toPersist: Partial<
      Record<AccountDocumentId, Record<string, unknown>>
    > = {};
    const toClear: AccountDocumentId[] = [];

    for (const id of pending) {
      const doc = await this.document(id);
      const count = this.updateCounts.get(id) ?? 0;
      if (count >= compactAfter) {
        const snapshot = Y.encodeStateAsUpdate(doc);
        this.ctx.storage.transactionSync(() => {
          writeSnapshot(sql, id, snapshot);
          deleteUpdates(sql, id);
        });
        const usage = this.sizes.get(doc);
        if (usage) usage.historyBytes = snapshot.byteLength;
        this.updateCounts.set(id, 0);
      }
      if (!dirtySet.has(id)) continue;
      // An invalid document stays here until it is fixed; Postgres keeps the
      // last valid one.
      const value = savedDocument(id, doc.getText("source").toString());
      if (value) toPersist[id] = value;
      toClear.push(id);
    }

    if (!toClear.length) return;
    const owner = this.owner();
    if (owner && Object.keys(toPersist).length > 0) {
      const updatedAt = new Date();
      await this.withDb((db) =>
        db
          .insert(userSettings)
          .values({ userId: owner, ...toPersist, updatedAt })
          .onConflictDoUpdate({
            target: userSettings.userId,
            set: { ...toPersist, updatedAt },
          }),
      );
    }
    this.ctx.storage.transactionSync(() => {
      for (const id of toClear)
        sql.exec("UPDATE documents SET dirty = 0 WHERE node_id = ?", id);
    });
  }

  override async alarm() {
    this.alarmScheduled = false;
    await this.flushDocuments(accountDocumentIds);
  }

  override async webSocketClose(ws: WebSocket, code: number, reason: string) {
    ws.close([1005, 1006, 1015].includes(code) ? 1000 : code, reason);
    if (!this.ctx.getWebSockets().some((s) => s.readyState === WebSocket.OPEN))
      await this.alarm();
  }
}
