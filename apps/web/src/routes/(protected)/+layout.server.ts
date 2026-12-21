import { redirect } from "@sveltejs/kit";
import { and, desc, eq, isNull } from "drizzle-orm";

import { project } from "#lib/server/db/schema.ts";
import { loadUserUsageMeters } from "#lib/server/usage.ts";

import type { LayoutServerLoad } from "./$types";

export const load: LayoutServerLoad = async ({ locals, url, cookies }) => {
  if (
    !locals.user &&
    !(url.pathname.startsWith("/project/") && cookies.get("texfolia_share"))
  ) {
    throw redirect(
      302,
      `/login?redirectTo=${encodeURIComponent(url.pathname + url.search)}`,
    );
  }

  if (!locals.user) {
    return {
      user: null,
      shellRecentProjects: [] as { id: string; name: string }[],
      usageMeters: [],
    };
  }

  const [shellRecentProjects, usageMeters] = await Promise.all([
    locals.db
      .select({ id: project.id, name: project.name })
      .from(project)
      .where(
        and(eq(project.ownerId, locals.user.id), isNull(project.deletedAt)),
      )
      .orderBy(desc(project.updatedAt))
      .limit(8),
    loadUserUsageMeters(locals.db, locals.user.id),
  ]);

  return {
    user: locals.user,
    shellRecentProjects,
    usageMeters,
  };
};
