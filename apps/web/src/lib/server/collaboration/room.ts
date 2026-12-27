import { and, eq, isNull } from "drizzle-orm";
import {
  type Connection,
  type ConnectionContext,
  getServerByName,
  type WSMessage,
} from "partyserver";
import * as v from "valibot";
import { YServer } from "y-partyserver";
import * as Y from "yjs";

import {
  ACCESS_REVOKED,
  type Person,
  type Presence,
} from "#lib/editor/protocol.ts";
import { RequestError } from "#lib/request-error.ts";
import {
  changedLines,
  documentRoomName,
  mergeExternalRevision,
  parseRoomName,
  planEdits,
  projectRoomName,
  replaceText,
  savedRevision,
  type TextEdit,
  undoEdits,
} from "#lib/server/collaboration/doc.ts";
import {
  type CollaborationIdentity,
  IDENTITY_HEADER,
} from "#lib/server/collaboration/identity.ts";
import { type Db, withDb } from "#lib/server/db/index.ts";
import { projectNode } from "#lib/server/db/schema.ts";
import {
  canWrite,
  resolveProjectAccess,
  sha256Hex,
} from "#lib/server/projects/access.ts";
import { collectGarbage } from "#lib/server/projects/garbage.ts";
import {
  MAX_PROJECT_BYTES,
  MissingSourceObject,
  readNodeText,
  saveNodeContent,
} from "#lib/server/projects/tree.ts";
import { createS3Client } from "#lib/server/storage.ts";

type ConnectionState = CollaborationIdentity & {
  readOnly: boolean;
  /** Set in the project's room, once the tab has said who and where it is. */
  presence?: Presence;
};

export type DocumentEdit =
  { edits: TextEdit[]; revision?: string } | { text: string; revision: string };
type DocumentRefusal = { ok: false; status: number; error: string };
/** `undo` takes the change back, where nobody has changed it since. */
export type EditResult =
  | { ok: true; text: string; revision: string; undo: TextEdit[] }
  | DocumentRefusal;

const presenceSchema = v.object({
  clientId: v.pipe(v.string(), v.uuid()),
  name: v.pipe(
    v.string(),
    v.transform((name) => name.slice(0, 100)),
  ),
  nodeId: v.nullable(v.pipe(v.string(), v.uuid())),
}) satisfies v.GenericSchema<Presence>;

const YJS_PREFIX = "yjs:";
const BASE_KEY = "base";
const DRAFT_KEY = "draft";
const CONFLICT_KEY = "conflict";
const OPEN_PREFIX = "open:";
// A stored value holds at most 2 MB, and a document may be larger.
const CHUNK_BYTES = 1_500_000;

const conflictError = {
  ok: false,
  status: 409,
  error:
    "This file has live edits that conflict with a revision from Git. Someone must choose which to keep in the editor.",
} as const;

/**
 * One live Yjs document, or one project's change feed. A document's text here is
 * authoritative: the object in storage is the last revision a build or Git read,
 * and `project_node.draft` says that this room has newer text.
 */
export class ProjectCollaboration extends YServer {
  static override options = { hibernate: true };

  /** The object the document was last equal to. Undefined until it is seeded. */
  #base: string | null | undefined;
  #draft = false;
  /** PostgreSQL knows about the draft. */
  #marked = false;
  #version = 0;
  #savedVersion = 0;
  #discarded = false;
  /** Storage, S3 and database steps run one at a time. */
  #queue: Promise<unknown> = Promise.resolve();

  get #room() {
    return parseRoomName(this.name);
  }

  get #node() {
    const { projectId, nodeId } = this.#room;
    return and(
      eq(projectNode.id, nodeId!),
      eq(projectNode.projectId, projectId),
    );
  }

  get #text() {
    return this.document.getText("content").toString();
  }

  #enqueue<T>(step: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(step, step);
    this.#queue = run.catch(() => {});
    return run;
  }

  override async onLoad() {
    if (this.#room.nodeId === null) return;
    const [chunks, state] = await Promise.all([
      this.ctx.storage.list<Uint8Array<ArrayBuffer>>({ prefix: YJS_PREFIX }),
      this.ctx.storage.get<string | boolean | null>([BASE_KEY, DRAFT_KEY]),
    ]);
    if (chunks.size)
      Y.applyUpdate(
        this.document,
        new Uint8Array(await new Blob([...chunks.values()]).arrayBuffer()),
      );
    this.#base = state.get(BASE_KEY) as string | null | undefined;
    this.#draft = state.get(DRAFT_KEY) === true;
    this.document.on("update", (_update: Uint8Array, origin: unknown) => {
      this.#version++;
      if (origin === savedRevision) return;
      this.#draft = true;
      if (!this.#marked)
        this.#enqueue(() => this.#mark()).catch((error) =>
          // The next edit, sync or save tries again.
          console.error("Draft was not recorded", this.name, error),
        );
    });
  }

  /** Runs a couple of seconds after an edit. */
  override async onSave() {
    if (this.#room.nodeId !== null) await this.#enqueue(() => this.#persist());
  }

  async #persist() {
    if (this.#discarded) return;
    if (this.#draft) await this.#mark();
    if (this.#savedVersion === this.#version) return;
    const version = this.#version;
    const state = Y.encodeStateAsUpdate(this.document);
    const entries: Record<string, unknown> = {
      [BASE_KEY]: this.#base ?? null,
      [DRAFT_KEY]: this.#draft,
    };
    let chunk = 0;
    for (; chunk * CHUNK_BYTES < state.byteLength; chunk++)
      entries[YJS_PREFIX + String(chunk).padStart(4, "0")] = state.slice(
        chunk * CHUNK_BYTES,
        (chunk + 1) * CHUNK_BYTES,
      );
    const stored = await this.ctx.storage.list({ prefix: YJS_PREFIX });
    await this.ctx.storage.transaction(async (tx) => {
      await tx.delete(
        [...stored.keys()].filter((key) => !Object.hasOwn(entries, key)),
      );
      await tx.put(entries);
    });
    this.#savedVersion = version;
  }

  async #mark() {
    if (this.#marked || !this.#draft) return;
    await withDb((db) =>
      db.update(projectNode).set({ draft: true }).where(this.#node),
    );
    this.#marked = true;
    await this.#projectRoom()
      .then((room) => room.announce("project-changed"))
      .catch((error: unknown) =>
        console.warn("Draft was not announced", this.name, error),
      );
  }

  /**
   * Seeds a new document, and brings an older one to a revision that Git wrote.
   * Only this room and Git change a text file's object. Returns false when that
   * revision conflicts with live edits.
   */
  async #sync(db: Db): Promise<boolean> {
    const [node] = await db
      .select({
        objectKey: projectNode.objectKey,
        kind: projectNode.kind,
        draft: projectNode.draft,
      })
      .from(projectNode)
      .where(and(this.#node, isNull(projectNode.deletedAt)));
    if (!node || node.kind !== "text") throw new Error("File not found");
    if (node.objectKey === this.#base) {
      if (await this.ctx.storage.delete(CONFLICT_KEY))
        this.broadcastCustomMessage("draft-settled");
      if (node.draft) await this.#unmark(db);
      return true;
    }

    const s3 = createS3Client();
    const incoming = await readNodeText(s3, node.objectKey);
    const base =
      this.#draft && this.#base !== undefined
        ? await readNodeText(s3, this.#base).catch((error: unknown) => {
            if (error instanceof MissingSourceObject) return null;
            throw error;
          })
        : undefined;

    // From here to the end the document and its base change together.
    const live = this.#text;
    const merged = !this.#draft
      ? incoming
      : live === incoming
        ? live
        : base == null
          ? null
          : mergeExternalRevision(live, base, incoming);
    if (merged === null) {
      await this.ctx.storage.put(CONFLICT_KEY, true);
      this.broadcastCustomMessage("draft-conflict");
      return false;
    }
    replaceText(this.document, merged, savedRevision);
    this.#base = node.objectKey;
    this.#draft = merged !== incoming;
    this.#marked = node.draft;
    this.#version++;
    await this.ctx.storage.delete(CONFLICT_KEY);
    this.broadcastCustomMessage("draft-settled");
    await this.#persist();
    if (node.draft) await this.#unmark(db);
    return true;
  }

  /** Clears PostgreSQL's mark once the document equals its stored revision. */
  async #unmark(db: Db) {
    if (this.#draft) return;
    this.#marked = false;
    await db.update(projectNode).set({ draft: false }).where(this.#node);
    // An edit during that update found the mark still set.
    await this.#mark();
  }

  /** Brings the document up to date before anything reads or changes it. */
  #ready() {
    return this.#enqueue(() => withDb((db) => this.#sync(db)));
  }

  async #current() {
    const text = this.#text;
    return { ok: true as const, text, revision: await sha256Hex(text) };
  }

  /** The current document, including edits nobody has built or committed. */
  async read() {
    await this.#ready();
    return this.#current();
  }

  /** Changes the live document if the caller's view of it still holds. */
  async edit(change: DocumentEdit): Promise<EditResult> {
    if (!(await this.#ready())) return conflictError;
    const text = this.#text;
    const revision = await sha256Hex(text);
    // Hashing yields, so check that no edit arrived in the meantime.
    if (text !== this.#text) return this.edit(change);
    if (change.revision !== undefined && change.revision !== revision)
      return {
        ok: false,
        status: 409,
        error: "The file changed since it was read. Read it again.",
      };
    const plan =
      "text" in change
        ? {
            ok: true as const,
            changes: changedLines(text, change.text),
            text: change.text,
          }
        : planEdits(text, change.edits);
    if (!plan.ok) return { ok: false, status: 409, error: plan.error };
    if (new TextEncoder().encode(plan.text).byteLength >= MAX_PROJECT_BYTES)
      return { ok: false, status: 413, error: "The file would be too large." };
    if ("edits" in change) {
      const ytext = this.document.getText("content");
      this.document.transact(() => {
        for (const { from, to, insert } of plan.changes.toReversed()) {
          ytext.delete(from, to - from);
          ytext.insert(from, insert);
        }
      }, "server");
    } else replaceText(this.document, plan.text, "server");
    const result = await this.#current();
    await this.#enqueue(() => this.#persist());
    return { ...result, undo: undoEdits(text, plan.changes) };
  }

  /** Stores the live text as the revision that builds and Git read. */
  async checkpoint(): Promise<{ ok: true } | DocumentRefusal> {
    const { projectId, nodeId } = this.#room;
    return this.#enqueue(() =>
      withDb(async (db): Promise<{ ok: true } | DocumentRefusal> => {
        if (!(await this.#sync(db))) return conflictError;
        if (!this.#draft) return { ok: true };
        const s3 = createS3Client();
        const version = this.#version;
        this.#base = await saveNodeContent(
          db,
          s3,
          projectId,
          nodeId!,
          this.#text,
          { expectedObjectKey: this.#base ?? null, storesDraft: true },
        );
        // Saving cleared the mark. Edits made meanwhile are a new draft.
        this.#marked = false;
        this.#draft = this.#version !== version;
        this.#version++;
        await this.#persist();
        await collectGarbage(db, s3, projectId);
        return { ok: true };
      }),
    ).catch((error: unknown) => {
      if (!(error instanceof RequestError)) throw error;
      return { ok: false, status: error.status, error: error.message };
    });
  }

  /** Git wrote a new revision. A document nobody opened yet reads it later. */
  async revisionWritten(): Promise<boolean> {
    return this.#base === undefined || (await this.#ready());
  }

  /** Settles a conflict between live edits and a revision from Git. */
  async resolveConflict(keep: "draft" | "saved") {
    await this.#enqueue(() =>
      withDb(async (db) => {
        if (await this.#sync(db)) return;
        const [node] = await db
          .select({ objectKey: projectNode.objectKey })
          .from(projectNode)
          .where(this.#node);
        const saved = await readNodeText(
          createS3Client(),
          node?.objectKey ?? null,
        );
        if (keep === "saved") replaceText(this.document, saved, savedRevision);
        this.#base = node?.objectKey ?? null;
        this.#draft = this.#text !== saved;
        this.#marked = false;
        this.#version++;
        await this.#persist();
        await this.#sync(db);
      }),
    );
  }

  /** Deletes the live document of a file that no longer exists. */
  async discard() {
    this.#discarded = true;
    for (const connection of this.getConnections())
      connection.close(ACCESS_REVOKED, "The file was deleted");
    await this.#enqueue(() => this.ctx.storage.deleteAll());
  }

  /** Has the document ready before a client can ask for it. */
  override async fetch(request: Request) {
    const { nodeId } = this.#room;
    if (nodeId !== null) {
      // Registered first, so that an access change reaches this connection.
      await this.#enqueue(async () =>
        (await this.#projectRoom()).documentOpened(nodeId),
      );
      await this.#ready();
    }
    return super.fetch(request);
  }

  override async onConnect(
    connection: Connection<ConnectionState>,
    context: ConnectionContext,
  ): Promise<void> {
    const identity = JSON.parse(
      decodeURIComponent(context.request.headers.get(IDENTITY_HEADER) ?? ""),
    ) as CollaborationIdentity;
    connection.setState({ ...identity, readOnly: true });
    await this.#enqueue(() => this.#applyAccess([connection]));
    if (this.#room.nodeId === null) return;
    // Asks for the client's offline edits, now that it may be allowed to write.
    super.onConnect(connection, context);
    this.sendCustomMessage(connection, "ready");
    if (await this.ctx.storage.get(CONFLICT_KEY))
      this.sendCustomMessage(connection, "draft-conflict");
  }

  override async onClose(
    connection: Connection,
    code: number,
    reason: string,
    wasClean: boolean,
  ) {
    super.onClose(connection, code, reason, wasClean);
    const { nodeId } = this.#room;
    if (nodeId === null) this.#sharePresence(connection);
    const abandoned = () =>
      [...this.getConnections()].every(({ id }) => id === connection.id);
    if (nodeId === null || this.#discarded || !abandoned()) return;
    // Nobody is editing, so what was typed becomes the stored revision.
    const saved = await this.checkpoint().catch((error: unknown) => {
      console.error("Closed draft was not stored", this.name, error);
      return { ok: false };
    });
    await this.#enqueue(async () => {
      const room = await this.#projectRoom();
      if (abandoned()) await room.documentClosed(nodeId);
      if (saved.ok) await room.announce("project-changed");
    });
  }

  override isReadOnly(connection: Connection): boolean {
    return (connection.state as ConnectionState | null)?.readOnly !== false;
  }

  override onMessage(connection: Connection, message: WSMessage) {
    if (this.#room.nodeId !== null) return super.onMessage(connection, message);
    const presence = v.parse(presenceSchema, JSON.parse(String(message)));
    connection.setState((previous: ConnectionState | null) => ({
      ...previous!,
      presence,
    }));
    this.#sharePresence();
  }

  /**
   * Tells the tabs of signed-in people who has the project open, and in which
   * file they are. A guest does not see who has access.
   */
  #sharePresence(closing?: Connection) {
    const signedIn = [...this.getConnections<ConnectionState>()].filter(
      ({ id, state }) => id !== closing?.id && state?.userId,
    );
    const people = signedIn.flatMap(({ state }): Person[] =>
      state?.presence && state.userId
        ? [{ ...state.presence, userId: state.userId }]
        : [],
    );
    for (const connection of signedIn) connection.send(JSON.stringify(people));
  }

  /**
   * A client asks whether its edits arrived. Messages keep their order, so every
   * edit it sent before asking is in the document already.
   */
  override async onCustomMessage(connection: Connection, message: string) {
    if (!message.startsWith("sync:")) return;
    const stored = await this.#enqueue(() => this.#persist()).then(
      () => true,
      (error: unknown) => {
        console.error("Edits were not stored", this.name, error);
        return false;
      },
    );
    this.sendCustomMessage(
      connection,
      message.replace("sync:", stored ? "synced:" : "sync-failed:"),
    );
  }

  #projectRoom() {
    return getServerByName(
      this.#namespace,
      projectRoomName(this.#room.projectId),
    );
  }

  get #namespace() {
    return (
      this.ctx.exports as unknown as {
        ProjectCollaboration: DurableObjectNamespace<ProjectCollaboration>;
      }
    ).ProjectCollaboration;
  }

  /** The project's room tracks open documents to reach them when access changes. */
  async documentOpened(nodeId: string) {
    await this.ctx.storage.put(OPEN_PREFIX + nodeId, true);
  }

  async documentClosed(nodeId: string) {
    await this.ctx.storage.delete(OPEN_PREFIX + nodeId);
  }

  async announce(change: "project-changed" | "reviews-changed") {
    this.broadcast(change);
  }

  /** Applies a sharing or role change to connections that are already open. */
  async accessChanged(): Promise<void> {
    const { projectId, nodeId } = this.#room;
    // Sent first, so that it also reaches those who are about to be cut off.
    if (nodeId === null) this.broadcast("project-changed");
    // Queued with new connections, so the latest answer is applied last.
    await this.#enqueue(() =>
      this.#applyAccess([...this.getConnections<ConnectionState>()]),
    );
    if (nodeId !== null) return;
    const open = await this.ctx.storage.list({ prefix: OPEN_PREFIX });
    await Promise.all(
      [...open.keys()].map(async (key) => {
        const room = await getServerByName(
          this.#namespace,
          documentRoomName(projectId, key.slice(OPEN_PREFIX.length)),
        );
        await room.accessChanged();
      }),
    );
  }

  async #applyAccess(connections: Connection<ConnectionState>[]) {
    if (!connections.length) return;
    const { projectId } = this.#room;
    const people = Map.groupBy(connections, ({ state }) =>
      JSON.stringify([state?.userId, state?.shareToken]),
    );
    await withDb(async (db) => {
      for (const theirs of people.values()) {
        const { state } = theirs[0]!;
        const access =
          state &&
          (await resolveProjectAccess(
            db,
            projectId,
            state.userId,
            state.shareToken,
          ));
        for (const connection of theirs) {
          if (!access) {
            connection.close(ACCESS_REVOKED, "Access revoked");
          } else {
            // y-partyserver keeps its own fields in the same state.
            connection.setState((previous) => ({
              ...previous!,
              readOnly: !canWrite(access.role),
            }));
          }
        }
      }
    });
  }
}
