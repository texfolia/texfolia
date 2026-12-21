import { and, eq, isNull } from "drizzle-orm";
import {
  type Connection,
  type ConnectionContext,
  getServerByName,
} from "partyserver";
import { YServer } from "y-partyserver";

import {
  applyExternalTextToYDoc,
  collaborationRoomName,
  parseCollaborationRoomName,
} from "#lib/server/collaboration/doc.ts";
import { createDb } from "#lib/server/db/index.ts";
import { projectNode } from "#lib/server/db/schema.ts";
import { readNodeText } from "#lib/server/projects/tree.ts";

import type { CloudflareBindings } from "../../app.d.ts";

export {
  applyExternalTextToYDoc,
  collaborationRoomName,
  parseCollaborationRoomName,
};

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

  override async onLoad(): Promise<void> {
    const parsed = parseCollaborationRoomName(this.name);
    if (!parsed) return;

    const connectionString =
      this.env?.HYPERDRIVE?.connectionString ?? this.env?.DATABASE_URL;
    if (!connectionString) return;

    const db = createDb(connectionString, { max: 1 });
    try {
      const [node] = await db
        .select({ objectKey: projectNode.objectKey, kind: projectNode.kind })
        .from(projectNode)
        .where(
          and(
            eq(projectNode.id, parsed.nodeId),
            eq(projectNode.projectId, parsed.projectId),
            isNull(projectNode.deletedAt),
          ),
        )
        .limit(1);
      if (!node || node.kind !== "text") return;

      const env = this.env as unknown as CloudflareBindings;
      const { resolveBuckets } = await import("#lib/server/storage.ts");
      const { sources } = resolveBuckets(env);
      const text = await readNodeText(sources, node.objectKey);
      if (text.length > 0 && this.document.getText("content").length === 0) {
        this.document.getText("content").insert(0, text);
      }
    } finally {
      await db.$client.end();
    }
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

/**
 * Pushes a committed external write (REST, Git, MCP, suggestion accept, or
 * `texfolia.toml` update) into the active PartyServer Yjs room so open editor
 * sessions converge immediately.
 */
export async function notifyCollaborationExternalWrite(
  platformEnv: App.Platform["env"] | undefined,
  projectId: string,
  nodeId: string,
  text: string,
): Promise<void> {
  const ns = platformEnv?.COLLABORATION;
  if (!ns) return;
  try {
    const room = collaborationRoomName(projectId, nodeId);
    const stub = await getServerByName(
      ns as unknown as Parameters<typeof getServerByName>[0],
      room,
    );
    await stub.fetch(
      new Request("https://internal/external-write", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      }),
    );
  } catch (err) {
    console.warn("[collaboration] external write sync failed:", err);
  }
}
