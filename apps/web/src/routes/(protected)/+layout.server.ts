import { redirect } from "@sveltejs/kit";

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

  return {
    user: locals.user ?? null,
  };
};
