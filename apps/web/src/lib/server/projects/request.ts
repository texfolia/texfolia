import { getRequestEvent } from "$app/server";
import { error } from "@sveltejs/kit";

import {
  type ProjectRole,
  resolveProjectAccess,
} from "#lib/server/projects/access.ts";

/** Resolves the current request's access to a project, or fails the request. */
export async function requireProject(
  projectId: string,
  permits?: (role: ProjectRole) => boolean,
) {
  const { locals, cookies } = getRequestEvent();
  const access = await resolveProjectAccess(
    locals.db,
    projectId,
    locals.user?.id ?? null,
    cookies.get("texfolia_share"),
  );
  if (!access) error(404, "Project not found");
  if (permits && !permits(access.role))
    error(403, "You do not have permission to do that");
  return { locals, access };
}
