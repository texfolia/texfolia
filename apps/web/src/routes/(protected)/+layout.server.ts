import { redirect } from "@sveltejs/kit";

import { listRecentProjects } from "#lib/server/projects/access.ts";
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
    listRecentProjects(locals.db, locals.user.id, 10),
    loadUserUsageMeters(locals.db, locals.user.id),
  ]);

  return {
    user: locals.user,
    shellRecentProjects,
    usageMeters,
  };
};
