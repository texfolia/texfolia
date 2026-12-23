import { parseCookies } from "better-auth/cookies";
import { and, eq, isNull } from "drizzle-orm";

import { createAuth } from "#lib/server/auth.ts";
import { collaborationRoom } from "#lib/server/collaboration.ts";
import {
  documentRoomName,
  parseRoomName,
} from "#lib/server/collaboration/doc.ts";
import {
  type CollaborationIdentity,
  IDENTITY_HEADER,
} from "#lib/server/collaboration/identity.ts";
import { type Db, withDb } from "#lib/server/db/index.ts";
import { projectNode } from "#lib/server/db/schema.ts";
import {
  resolveProjectAccess,
  SHARE_COOKIE,
} from "#lib/server/projects/access.ts";

const ROOM_PATH = /^\/api\/collaboration\/([^/]+)\/([^/]+)$/;

/** Connects a WebSocket to the room it asks for. Leaves other requests alone. */
export async function collaborate(request: Request) {
  const room = ROOM_PATH.exec(new URL(request.url).pathname);
  if (!room) return;
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
    return new Response("Expected WebSocket upgrade", { status: 426 });
  return withDb(async (db) => {
    const session = await createAuth(db).api.getSession({
      headers: request.headers,
    });
    const cookies = parseCookies(request.headers.get("Cookie") ?? "");
    return connectToRoom(
      db,
      request,
      { projectId: room[1]!, nodeId: room[2]! },
      {
        userId: session?.user.id ?? null,
        shareToken: cookies.get(SHARE_COOKIE) ?? null,
      },
    );
  });
}

/** Forwards an authorized WebSocket upgrade to the room it names. */
async function connectToRoom(
  db: Db,
  request: Request,
  params: { projectId: string; nodeId: string },
  identity: CollaborationIdentity,
): Promise<Response> {
  const access = await resolveProjectAccess(
    db,
    params.projectId,
    identity.userId,
    identity.shareToken,
  );
  if (!access) return new Response("Project not found", { status: 404 });
  const name = documentRoomName(params.projectId, params.nodeId);
  if (parseRoomName(name).nodeId !== null) {
    const [node] = await db
      .select({ kind: projectNode.kind })
      .from(projectNode)
      .where(
        and(
          eq(projectNode.id, params.nodeId),
          eq(projectNode.projectId, params.projectId),
          isNull(projectNode.deletedAt),
        ),
      );
    if (node?.kind !== "text")
      return new Response("File not found", { status: 404 });
  }
  const headers = new Headers(request.headers);
  headers.set(IDENTITY_HEADER, encodeURIComponent(JSON.stringify(identity)));
  const room = await collaborationRoom(name);
  return room.fetch(new Request(request.url, { headers }));
}
