import { getCookie } from "@tanstack/react-start/server";

import { RequestError } from "#lib/request-error.ts";
import {
  type ProjectRole,
  requireProjectAccess,
  SHARE_COOKIE,
} from "#lib/server/projects/access.ts";
import type { RequestContext } from "#lib/server/services.ts";

/** Resolves the current request's access to a project, or refuses it. */
export function requireProject(
  { db, user }: Pick<RequestContext, "db" | "user">,
  projectId: string,
  permits?: (role: ProjectRole) => boolean,
) {
  return requireProjectAccess(
    db,
    projectId,
    { userId: user?.id ?? null, shareToken: getCookie(SHARE_COOKIE) },
    permits,
  );
}

/** Resolves the signed-in person, or refuses the request. */
export function requireUser({ user }: Pick<RequestContext, "user">) {
  if (!user) throw new RequestError(401, "Sign in to continue");
  return user;
}
