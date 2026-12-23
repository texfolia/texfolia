import { GetObjectCommand, NoSuchKey } from "@aws-sdk/client-s3";
import { error, json } from "@sveltejs/kit";
import { env } from "cloudflare:workers";
import { and, eq, isNull } from "drizzle-orm";
import * as v from "valibot";

import {
  notifyCollaborationExternalWrite,
  notifyProjectChanged,
} from "#lib/server/collaboration.ts";
import { projectNode } from "#lib/server/db/schema.ts";
import { canWrite, resolveProjectAccess } from "#lib/server/projects/access.ts";
import { readNodeText, saveNodeContent } from "#lib/server/projects/tree.ts";

import type { RequestHandler } from "./$types";

const putTextSchema = v.object({
  content: v.string(),
  expectedObjectKey: v.optional(v.nullable(v.string())),
});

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
    const obj = await locals.s3
      .send(
        new GetObjectCommand({
          Bucket: env.SOURCES_BUCKET,
          Key: node.objectKey,
        }),
      )
      .catch((cause: unknown) => {
        if (cause instanceof NoSuchKey) error(404, "Object not found");
        throw cause;
      });
    if (!obj.Body) throw error(404, "Object not found");
    return new Response(obj.Body.transformToWebStream(), {
      headers: {
        "Content-Type": obj.ContentType ?? "application/octet-stream",
        "Cache-Control": "private, max-age=60",
      },
    });
  }

  const content = await readNodeText(locals.s3, node.objectKey);
  return json({
    id: node.id,
    name: node.name,
    kind: node.kind,
    content,
    objectKey: node.objectKey,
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
  if (!access || !canWrite(access.role)) {
    throw error(403, "Write access required");
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    const rawBody = await request.json().catch(() => null);
    const parsed = v.safeParse(putTextSchema, rawBody);
    if (!parsed.success) {
      throw error(400, parsed.issues[0]?.message ?? "Invalid content payload");
    }

    const saved = await saveNodeContent(
      locals.db,
      locals.s3,
      params.projectId,
      params.nodeId,
      parsed.output.content,
      "text/plain; charset=utf-8",
      { expectedObjectKey: parsed.output.expectedObjectKey },
    );
    if (!saved.ok) throw error(saved.status, saved.error);

    await notifyCollaborationExternalWrite(
      locals.bindings,
      params.projectId,
      params.nodeId,
      parsed.output.content,
    );
    return json({
      ok: true,
      objectKey: saved.objectKey,
      sizeBytes: saved.sizeBytes,
      updatedAt: saved.updatedAt.toISOString(),
    });
  }

  const bytes = new Uint8Array(await request.arrayBuffer());
  const saved = await saveNodeContent(
    locals.db,
    locals.s3,
    params.projectId,
    params.nodeId,
    bytes,
    contentType || "application/octet-stream",
  );
  if (!saved.ok) throw error(saved.status, saved.error);

  await notifyProjectChanged(locals.bindings, params.projectId);
  return json({
    ok: true,
    objectKey: saved.objectKey,
    sizeBytes: saved.sizeBytes,
    updatedAt: saved.updatedAt.toISOString(),
  });
};
