import { error, json } from "@sveltejs/kit";
import * as v from "valibot";

import { canWrite, resolveProjectAccess } from "#lib/server/projects/access.ts";
import {
  createNodeSchema,
  createProjectNode,
  deleteProjectNode,
  listProjectNodes,
  renameOrMoveProjectNode,
} from "#lib/server/projects/tree.ts";

import type { RequestHandler } from "./$types";

const textExt = /\.(tex|bib|sty|cls|bst|txt|md|json|toml|yaml|yml|csv)$/i;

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
  if (!access || !canWrite(access.role)) {
    throw error(403, "Write access required");
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    const uploaded = form
      .getAll("files")
      .filter((f): f is File => f instanceof File);
    const parentId = (form.get("parentId") as string | null) || null;

    for (const file of uploaded) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const isText = textExt.test(file.name) || file.type.startsWith("text/");
      const res = await createProjectNode(
        locals.db,
        locals.sources,
        params.projectId,
        {
          name: file.name,
          kind: isText ? "text" : "binary",
          parentId,
          content: isText ? new TextDecoder().decode(bytes) : bytes,
          contentType:
            file.type ||
            (isText ? "text/plain; charset=utf-8" : "application/octet-stream"),
        },
      );
      if (!res.ok) throw error(res.status, res.error);
    }

    return json({ nodes: await listProjectNodes(locals.db, params.projectId) });
  }

  const rawBody = await request.json().catch(() => null);
  const parsed = v.safeParse(createNodeSchema, rawBody);
  if (!parsed.success) {
    throw error(400, parsed.issues[0]?.message ?? "Invalid node payload");
  }

  const created = await createProjectNode(
    locals.db,
    locals.sources,
    params.projectId,
    parsed.output,
  );
  if (!created.ok) throw error(created.status, created.error);

  return json({ nodes: created.nodes });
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
  if (!access || !canWrite(access.role)) {
    throw error(403, "Write access required");
  }

  const rawBody = await request.json().catch(() => null);
  const result = await renameOrMoveProjectNode(
    locals.db,
    params.projectId,
    rawBody,
  );
  if (!result.ok) throw error(result.status, result.error);

  return json({ nodes: result.nodes });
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
  if (!access || !canWrite(access.role)) {
    throw error(403, "Write access required");
  }

  const nodeId = url.searchParams.get("nodeId");
  if (!nodeId) throw error(400, "Missing nodeId");

  const result = await deleteProjectNode(locals.db, params.projectId, nodeId);
  if (!result.ok) throw error(result.status, result.error);

  return json({ nodes: result.nodes });
};
