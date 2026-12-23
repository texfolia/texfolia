import { error, json } from "@sveltejs/kit";
import * as v from "valibot";

import { notifyProjectChanged } from "#lib/server/collaboration.ts";
import { canWrite, resolveProjectAccess } from "#lib/server/projects/access.ts";
import {
  createProjectNode,
  listProjectNodes,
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

  const form = await request.formData();
  const parent = v.safeParse(
    v.nullable(v.pipe(v.string(), v.uuid())),
    form.get("parentId"),
  );
  if (!parent.success) error(400, "Invalid parent folder");
  const uploaded = form.getAll("files");
  if (!uploaded.length || !uploaded.every((entry) => entry instanceof File)) {
    error(400, "Choose at least one file");
  }

  for (const file of uploaded) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const isText = textExt.test(file.name) || file.type.startsWith("text/");
    const res = await createProjectNode(
      locals.db,
      locals.s3,
      params.projectId,
      {
        name: file.name,
        kind: isText ? "text" : "binary",
        parentId: parent.output,
        content: isText ? new TextDecoder().decode(bytes) : bytes,
        contentType: file.type || undefined,
      },
    );
    if (!res.ok) error(res.status, res.error);
  }

  await notifyProjectChanged(locals.bindings, params.projectId);
  return json({ nodes: await listProjectNodes(locals.db, params.projectId) });
};
