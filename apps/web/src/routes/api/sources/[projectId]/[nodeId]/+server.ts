import { GetObjectCommand } from "@aws-sdk/client-s3";
import { error } from "@sveltejs/kit";
import { env } from "cloudflare:workers";
import { and, eq, isNull } from "drizzle-orm";

import { projectNode } from "#lib/server/db/schema.ts";
import { requireProject } from "#lib/server/projects/request.ts";

import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ params }) => {
  const { locals } = await requireProject(params.projectId);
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
  if (!node || node.kind === "folder") error(404, "File not found");

  const headers = {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "private, max-age=60",
    // Project files are untrusted and share this origin.
    "Content-Security-Policy": "sandbox",
  };
  if (!node.objectKey) return new Response(null, { headers });
  const object = await locals.s3.send(
    new GetObjectCommand({ Bucket: env.SOURCES_BUCKET, Key: node.objectKey }),
  );
  if (!object.Body) error(404, "File not found");
  if (node.kind === "binary")
    headers["Content-Type"] = object.ContentType ?? "application/octet-stream";
  return new Response(object.Body.transformToWebStream(), { headers });
};
