import type { Connection, ConnectionContext } from "partyserver";
import { YServer } from "y-partyserver";

import { applyExternalTextToYDoc } from "#lib/server/collaboration/doc.ts";
import { resolveBuckets } from "#lib/server/storage.ts";

export interface CollaborationConnectionState {
  readOnly: boolean;
  userId: string;
  name: string;
}

/**
 * PartyServer + y-partyserver Durable Object for live Yjs document sync.
 * One room per `(projectId, nodeId)`. PostgreSQL + R2 remain authoritative for
 * committed revisions; this DO owns live collaborative editing state and
 * converges external writes into active sessions.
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
    connection.setState({
      readOnly,
      userId,
      name,
    } satisfies CollaborationConnectionState);
    await super.onConnect(connection, ctx);
  }

  override isReadOnly(connection: Connection): boolean {
    const state = connection.state as CollaborationConnectionState | null;
    return state?.readOnly === true;
  }

  override async onStart(props?: Record<string, unknown>): Promise<void> {
    if (typeof props?.objectKey === "string") {
      const { sources } = resolveBuckets(this.env, this.env);
      const object = await sources.get(props.objectKey);
      if (object)
        this.document.getText("content").insert(0, await object.text());
    }
    await super.onStart();
  }

  override async onRequest(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname === "/external-write") {
      const body = (await request.json()) as { text?: unknown };
      if (typeof body.text !== "string") {
        return new Response("Invalid text payload", { status: 400 });
      }
      applyExternalTextToYDoc(this.document, body.text);
      return new Response(JSON.stringify({ ok: true }), {
        headers: { "Content-Type": "application/json" },
      });
    }
    return super.onRequest(request);
  }
}
