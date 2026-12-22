import { error } from "@sveltejs/kit";

import { getCompileArtifact } from "#lib/server/compile.ts";
import { resolveProjectAccess } from "#lib/server/projects/access.ts";

import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ params, locals, cookies }) => {
  const access = await resolveProjectAccess(
    locals.db,
    params.projectId,
    locals.user?.id ?? null,
    cookies.get("texfolia_share"),
  );
  if (!access) throw error(404, "Project not found");

  const obj = await getCompileArtifact(
    locals.db,
    locals.artifacts,
    params.projectId,
    params.jobId,
    "synctex",
  );
  if (!obj) throw error(404, "Build artifact not found");

  return new Response(await obj.arrayBuffer(), {
    headers: {
      "Content-Type": "application/octet-stream",
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
};
