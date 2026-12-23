import { and, eq, isNull } from "drizzle-orm";

import { collaborationRoom } from "#lib/server/collaboration.ts";
import {
  documentRoomName,
  parseRoomName,
} from "#lib/server/collaboration/doc.ts";
import {
  type CollaborationIdentity,
  IDENTITY_HEADER,
} from "#lib/server/collaboration/identity.ts";
import type { Db } from "#lib/server/db/index.ts";
import { projectNode } from "#lib/server/db/schema.ts";
import { resolveProjectAccess } from "#lib/server/projects/access.ts";

/** Forwards an authorized WebSocket upgrade to the room it names. */
export async function connectToRoom(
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
