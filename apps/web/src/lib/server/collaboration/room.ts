import { GetObjectCommand } from "@aws-sdk/client-s3";
import { env } from "cloudflare:workers";
import type { Connection, ConnectionContext } from "partyserver";
import { YServer } from "y-partyserver";
import * as Y from "yjs";

import {
  applyExternalTextToYDoc,
  mergeExternalDraft,
  parseCollaborationRoomName,
} from "#lib/server/collaboration/doc.ts";
import { createS3Client } from "#lib/server/storage.ts";

export interface CollaborationConnectionState {
  readOnly: boolean;
  reviews?: boolean;
  userId: string;
  name: string;
}

const YJS_STATE_KEY = "yjs";
const OBJECT_KEY = "objectKey";
const SAVED_TEXT_KEY = "savedText";
const CONFLICT_KEY = "conflict";

/**
 * PartyServer + y-partyserver Durable Object for live Yjs document sync.
 * One room per `(projectId, nodeId)`. The Durable Object owns the durable live
 * draft; PostgreSQL and S3 own immutable saved revisions.
 */
export class ProjectCollaboration extends YServer {
  static override options = {
    hibernate: true,
  };

  override async onConnect(
    connection: Connection,
    ctx: ConnectionContext,
  ): Promise<void> {
    const readOnly =
      ctx.request.headers.get("X-Collaboration-ReadOnly") === "true";
    const userId =
      ctx.request.headers.get("X-Collaboration-User-Id") ?? "guest";
    const name =
      ctx.request.headers.get("X-Collaboration-User-Name") ?? "Guest";
    const reviews =
      ctx.request.headers.get("X-Collaboration-Reviews") === "true";
    connection.setState({
      readOnly,
      reviews,
      userId,
      name,
    } satisfies CollaborationConnectionState);
    if (!reviews) {
      const key = await this.ctx.storage.get<string>(OBJECT_KEY);
      await this.#seedDraft(key ?? null);
      await super.onConnect(connection, ctx);
      if (await this.ctx.storage.get<boolean>(CONFLICT_KEY))
        this.sendCustomMessage(connection, "draft-conflict");
    }
  }

  override isReadOnly(connection: Connection): boolean {
    const state = connection.state as CollaborationConnectionState | null;
    return state?.readOnly === true;
  }

  override async onStart(props?: Record<string, unknown>): Promise<void> {
    if (typeof props?.objectKey === "string") {
      await this.ctx.storage.put(OBJECT_KEY, props.objectKey);
    }
    await super.onStart();
  }

  override async onLoad(): Promise<void> {
    if (this.#isReviewsRoom()) return;
    const stored = await this.ctx.storage.get<Uint8Array>(YJS_STATE_KEY);
    if (stored) {
      Y.applyUpdate(this.document, stored);
      return;
    }
    const key = await this.ctx.storage.get<string>(OBJECT_KEY);
    if (key) await this.#seedDraft(key);
  }

  async #seedDraft(key: string | null) {
    if ((await this.ctx.storage.get<string>(SAVED_TEXT_KEY)) !== undefined) {
      return;
    }

    let savedText = "";
    if (key) {
      const { Body } = await createS3Client().send(
        new GetObjectCommand({ Bucket: env.SOURCES_BUCKET, Key: key }),
      );
      if (!Body) throw new Error("Saved revision has no source body");
      savedText = await Body.transformToString();
      if ((await this.ctx.storage.get<string>(SAVED_TEXT_KEY)) !== undefined) {
        return;
      }
    }
    if (savedText) this.document.getText("content").insert(0, savedText);
    await this.ctx.storage.put({
      [SAVED_TEXT_KEY]: savedText,
      [YJS_STATE_KEY]: Y.encodeStateAsUpdate(this.document),
    });
  }

  override async onSave(): Promise<void> {
    if (this.#isReviewsRoom()) return;
    await this.ctx.storage.put(
      YJS_STATE_KEY,
      Y.encodeStateAsUpdate(this.document),
    );
  }

  override async onMessage(
    connection: Connection,
    message: string | ArrayBuffer | ArrayBufferView,
  ) {
    const state = connection.state as CollaborationConnectionState | null;
    if (!state?.reviews) await super.onMessage(connection, message);
  }

  override async onRequest(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname === "/reviews-changed") {
      this.broadcast("reviews-changed");
      return new Response(null, { status: 204 });
    }
    if (request.method === "POST" && url.pathname === "/project-changed") {
      this.broadcast("project-changed");
      return new Response(null, { status: 204 });
    }
    if (request.method === "GET" && url.pathname === "/snapshot") {
      if (this.#isReviewsRoom()) {
        return new Response("Not a document room", { status: 400 });
      }
      await this.#seedDraft(url.searchParams.get("objectKey"));
      const base = await this.ctx.storage.get<string>(SAVED_TEXT_KEY);
      return Response.json({
        text: this.document.getText("content").toString(),
        base,
      });
    }
    if (request.method === "POST" && url.pathname === "/checkpointed") {
      if (this.#isReviewsRoom()) {
        return new Response("Not a document room", { status: 400 });
      }
      const body: { base?: unknown; text?: unknown } = await request.json();
      if (typeof body.base !== "string" || typeof body.text !== "string") {
        return new Response("Invalid checkpoint", { status: 400 });
      }
      const base = await this.ctx.storage.get<string>(SAVED_TEXT_KEY);
      if (base !== body.base && base !== body.text) {
        return new Response("Draft base changed", { status: 409 });
      }
      await this.ctx.storage.put({
        [SAVED_TEXT_KEY]: body.text,
        [YJS_STATE_KEY]: Y.encodeStateAsUpdate(this.document),
      });
      await this.#settleConflict();
      return new Response(null, { status: 204 });
    }
    if (request.method === "POST" && url.pathname === "/external-write") {
      if (this.#isReviewsRoom()) {
        return new Response("Not a document room", { status: 400 });
      }
      const body = (await request.json()) as { text?: unknown };
      if (typeof body.text !== "string") {
        return new Response("Invalid text payload", { status: 400 });
      }
      const saved = await this.ctx.storage.get<string>(SAVED_TEXT_KEY);
      const live = this.document.getText("content").toString();
      const merged = mergeExternalDraft(live, saved ?? live, body.text);
      if (merged === null) {
        await this.ctx.storage.put(CONFLICT_KEY, true);
        this.broadcastCustomMessage("draft-conflict");
        return Response.json({ ok: false, conflict: true }, { status: 409 });
      }
      applyExternalTextToYDoc(this.document, merged);
      await this.ctx.storage.put({
        [SAVED_TEXT_KEY]: body.text,
        [YJS_STATE_KEY]: Y.encodeStateAsUpdate(this.document),
      });
      await this.#settleConflict();
      return Response.json({ ok: true });
    }
    return super.onRequest(request);
  }

  async #settleConflict() {
    if (await this.ctx.storage.delete(CONFLICT_KEY))
      this.broadcastCustomMessage("draft-settled");
  }

  #isReviewsRoom() {
    return parseCollaborationRoomName(this.name)?.nodeId === "reviews";
  }
}
