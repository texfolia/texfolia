import { getCookie } from "@tanstack/react-start/server";

import { RequestError } from "#lib/request-error.ts";
import {
  type ProjectRole,
  resolveProjectAccess,
  SHARE_COOKIE,
} from "#lib/server/projects/access.ts";
import type { RequestContext } from "#lib/server/services.ts";

/** Resolves the current request's access to a project, or refuses it. */
export async function requireProject(
  { db, user }: Pick<RequestContext, "db" | "user">,
  projectId: string,
  permits?: (role: ProjectRole) => boolean,
) {
  const access = await resolveProjectAccess(
    db,
    projectId,
    user?.id ?? null,
    getCookie(SHARE_COOKIE),
  );
  if (!access) throw new RequestError(404, "Project not found");
  if (permits && !permits(access.role))
    throw new RequestError(403, "You do not have permission to do that");
  return access;
}

/** Resolves the signed-in person, or refuses the request. */
export function requireUser({ user }: Pick<RequestContext, "user">) {
  if (!user) throw new RequestError(401, "Sign in to continue");
  return user;
}
