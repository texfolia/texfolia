import { error, json } from "@sveltejs/kit";
import { and, eq, isNull } from "drizzle-orm";

import { projectNode } from "#lib/server/db/schema.ts";
import {
  buildNodePaths,
  canWrite,
  resolveProjectAccess,
  sha256Hex,
} from "#lib/server/projects.ts";

import type { RequestHandler } from "./$types";

export const POST: RequestHandler = async ({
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

  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    const uploaded = form
      .getAll("files")
      .filter((f): f is File => f instanceof File);
    const parentId = (form.get("parentId") as string | null) || null;
    const textExt = /\.(tex|bib|sty|cls|bst|txt|md|json|toml|yaml|yml|csv)$/i;

    for (const file of uploaded) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const hash = await sha256Hex(bytes);
      const objectKey = `projects/${params.projectId}/sources/${hash}`;
      const isText = textExt.test(file.name) || file.type.startsWith("text/");
      await locals.sources.put(objectKey, bytes, {
        contentType:
          file.type ||
          (isText ? "text/plain; charset=utf-8" : "application/octet-stream"),
      });
      await locals.db.insert(projectNode).values({
        projectId: params.projectId,
        parentId,
        name: file.name,
        kind: isText ? "text" : "binary",
        objectKey,
        sizeBytes: BigInt(bytes.byteLength),
      });
    }
  } else {
    const body = (await request.json()) as {
      name?: string;
      kind?: "folder" | "text";
      parentId?: string | null;
      content?: string;
    };
    const name = body.name?.trim();
    if (!name || name.includes("/") || name.includes(".."))
      throw error(400, "Invalid name");
    const kind = body.kind === "folder" ? "folder" : "text";
    let objectKey: string | null = null;
    let sizeBytes = 0n;

    if (kind === "text") {
      const bytes = new TextEncoder().encode(body.content ?? "");
      const hash = await sha256Hex(bytes);
      objectKey = `projects/${params.projectId}/sources/${hash}`;
      sizeBytes = BigInt(bytes.byteLength);
      await locals.sources.put(objectKey, bytes, {
        contentType: "text/plain; charset=utf-8",
      });
    }

    await locals.db.insert(projectNode).values({
      projectId: params.projectId,
      parentId: body.parentId ?? null,
      name,
      kind,
      objectKey,
      sizeBytes,
    });
  }

  const all = await locals.db
    .select()
    .from(projectNode)
    .where(
      and(
        eq(projectNode.projectId, params.projectId),
        isNull(projectNode.deletedAt),
      ),
    );
  return json({ nodes: buildNodePaths(all) });
};

export const PATCH: RequestHandler = async ({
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

  const body = (await request.json()) as {
    nodeId?: string;
    name?: string;
    parentId?: string | null;
  };
  if (!body.nodeId) throw error(400, "Missing nodeId");

  const updates: { name?: string; parentId?: string | null; updatedAt: Date } =
    {
      updatedAt: new Date(),
    };
  if (body.name !== undefined) {
    const trimmed = body.name.trim();
    if (!trimmed || trimmed.includes("/") || trimmed.includes(".."))
      throw error(400, "Invalid name");
    updates.name = trimmed;
  }
  if (body.parentId !== undefined) updates.parentId = body.parentId;

  await locals.db
    .update(projectNode)
    .set(updates)
    .where(
      and(
        eq(projectNode.id, body.nodeId),
        eq(projectNode.projectId, params.projectId),
      ),
    );

  const all = await locals.db
    .select()
    .from(projectNode)
    .where(
      and(
        eq(projectNode.projectId, params.projectId),
        isNull(projectNode.deletedAt),
      ),
    );
  return json({ nodes: buildNodePaths(all) });
};

export const DELETE: RequestHandler = async ({
  params,
  url,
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

  const nodeId = url.searchParams.get("nodeId");
  if (!nodeId) throw error(400, "Missing nodeId");

  await locals.db
    .update(projectNode)
    .set({ deletedAt: new Date() })
    .where(
      and(
        eq(projectNode.id, nodeId),
        eq(projectNode.projectId, params.projectId),
      ),
    );

  const all = await locals.db
    .select()
    .from(projectNode)
    .where(
      and(
        eq(projectNode.projectId, params.projectId),
        isNull(projectNode.deletedAt),
      ),
    );
  return json({ nodes: buildNodePaths(all) });
};
