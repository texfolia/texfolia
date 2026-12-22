import { error } from "@sveltejs/kit";
import { and, eq, isNull } from "drizzle-orm";

import { collaborationRoomName } from "#lib/server/collaboration.ts";
import type { ProjectCollaboration } from "#lib/server/collaboration/room.ts";
import { projectNode } from "#lib/server/db/schema.ts";
import { canWrite, resolveProjectAccess } from "#lib/server/projects/access.ts";

import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({
  params,
  request,
  locals,
  cookies,
}) => {
  const access = await resolveProjectAccess(
    locals.db,
    params.projectId,
    locals.user?.id ?? null,
    cookies.get("texfolia_share"),
  );
  if (!access) throw error(401, "Unauthorized");

  const reviews = params.nodeId === "reviews";
  let objectKey: string | null = null;
  if (!reviews) {
    const [node] = await locals.db
      .select({ kind: projectNode.kind, objectKey: projectNode.objectKey })
      .from(projectNode)
      .where(
        and(
          eq(projectNode.id, params.nodeId),
          eq(projectNode.projectId, params.projectId),
          isNull(projectNode.deletedAt),
        ),
      )
      .limit(1);
    if (!node || node.kind !== "text") {
      throw error(404, "File not found");
    }
    objectKey = node.objectKey;
  }

  const ns = locals.bindings?.COLLABORATION;
  if (!ns) {
    throw error(503, "Collaboration service unavailable");
  }

  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
    throw error(426, "Expected WebSocket upgrade");
  }

  const userId =
    locals.user?.id ??
    `guest:${cookies.get("texfolia_share")?.slice(0, 8) ?? "anon"}`;
  const userName = (locals.user?.name ?? "Guest").slice(0, 64);
  const readOnly = !canWrite(access.role);

  const { getServerByName } = await import("partyserver");
  const room = collaborationRoomName(params.projectId, params.nodeId);
  const stub = await getServerByName(
    // The adapter cannot infer the class exported by the separately built room bundle.
    ns as DurableObjectNamespace & DurableObjectNamespace<ProjectCollaboration>,
    room,
    { props: { objectKey } },
  );

  const headers = new Headers(request.headers);
  headers.set("X-Collaboration-ReadOnly", String(readOnly || reviews));
  headers.set("X-Collaboration-Reviews", String(reviews));
  headers.set("X-Collaboration-User-Id", userId);
  headers.set("X-Collaboration-User-Name", userName);

  return stub.fetch(new Request(request.url, { headers }));
};
