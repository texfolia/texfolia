import { error } from "@sveltejs/kit";

import { resolveProjectAccess } from "#lib/server/projects.ts";

import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ params, locals, cookies }) => {
  const access = await resolveProjectAccess(
    locals.db,
    params.projectId,
    locals.user?.id ?? null,
    cookies.get("texfolia_share"),
  );
  if (!access) throw error(404, "Project not found");

  const key = `builds/${params.projectId}/${params.jobId}/output.synctex`;
  const obj = await locals.artifacts.get(key);
  if (!obj) throw error(404, "SyncTeX not found");

  return new Response(await obj.arrayBuffer(), {
    headers: {
      "Content-Type": "application/octet-stream",
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
};
