import { error, json } from "@sveltejs/kit";

import { listCompileJobs } from "#lib/server/compile.ts";
import { resolveProjectAccess } from "#lib/server/projects/access.ts";
import { loadProjectConfig } from "#lib/server/projects/config.ts";
import { listProjectNodes } from "#lib/server/projects/tree.ts";

import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ params, locals, cookies }) => {
  const access = await resolveProjectAccess(
    locals.db,
    params.projectId,
    locals.user?.id ?? null,
    cookies.get("texfolia_share"),
  );
  if (!access) throw error(404, "Project not found");

  const [nodes, jobs] = await Promise.all([
    listProjectNodes(locals.db, params.projectId),
    listCompileJobs(locals.db, params.projectId, 10),
  ]);

  const config = await loadProjectConfig(
    locals.db,
    locals.s3,
    params.projectId,
    nodes,
  );

  return json(
    {
      id: access.project.id,
      name: access.project.name,
      role: access.role,
      configEngine: config.engine,
      configMainFile: config.mainFile,
      files: nodes.map((n) => ({
        id: n.id,
        parentId: n.parentId,
        name: n.name,
        path: n.path,
        kind: n.kind,
        sizeBytes: n.sizeBytes,
        objectKey: n.objectKey,
      })),
      builds: jobs,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
};
