import { error, json } from "@sveltejs/kit";
import { and, eq, isNull } from "drizzle-orm";

import { syncLocalRoomText } from "#lib/server/collaboration.ts";
import { projectNode } from "#lib/server/db/schema.ts";
import {
  canWrite,
  readNodeText,
  resolveProjectAccess,
  saveNodeContent,
} from "#lib/server/projects.ts";

import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ params, locals, cookies }) => {
  const access = await resolveProjectAccess(
    locals.db,
    params.projectId,
    locals.user?.id ?? null,
    cookies.get("texfolia_share"),
  );
  if (!access) throw error(404, "Project not found");

  const [node] = await locals.db
    .select()
    .from(projectNode)
    .where(
      and(
        eq(projectNode.id, params.nodeId),
        eq(projectNode.projectId, params.projectId),
        isNull(projectNode.deletedAt),
      ),
    )
    .limit(1);
  if (!node || node.kind === "folder") throw error(404, "File not found");

  if (node.kind === "binary") {
    if (!node.objectKey) return new Response(new Uint8Array(), { status: 200 });
    const obj = await locals.sources.get(node.objectKey);
    if (!obj) throw error(404, "Object not found");
    return new Response(await obj.arrayBuffer(), {
      headers: {
        "Content-Type": obj.contentType || "application/octet-stream",
        "Cache-Control": "private, max-age=60",
      },
    });
  }

  const content = await readNodeText(locals.sources, node.objectKey);
  return json({
    id: node.id,
    name: node.name,
    kind: node.kind,
    content,
    sizeBytes: Number(node.sizeBytes),
    updatedAt: node.updatedAt.toISOString(),
  });
};

export const PUT: RequestHandler = async ({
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
  if (!access || !canWrite(access.role))
    throw error(403, "Write access required");

  const [node] = await locals.db
    .select()
    .from(projectNode)
    .where(
      and(
        eq(projectNode.id, params.nodeId),
        eq(projectNode.projectId, params.projectId),
        isNull(projectNode.deletedAt),
      ),
    )
    .limit(1);
  if (!node || node.kind === "folder") throw error(404, "File not found");

  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    const body = (await request.json()) as { content?: string };
    const text = body.content ?? "";
    const saved = await saveNodeContent(
      locals.db,
      locals.sources,
      params.projectId,
      node.id,
      text,
    );
    syncLocalRoomText(params.projectId, node.id, text);
    return json({ ok: true, ...saved });
  }

  const bytes = new Uint8Array(await request.arrayBuffer());
  const saved = await saveNodeContent(
    locals.db,
    locals.sources,
    params.projectId,
    node.id,
    bytes,
    contentType || "application/octet-stream",
  );
  return json({ ok: true, ...saved });
};
