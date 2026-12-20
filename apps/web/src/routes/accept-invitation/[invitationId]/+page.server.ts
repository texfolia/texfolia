import { redirect } from "@sveltejs/kit";

import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ params, locals, url }) => {
  if (!locals.user) {
    throw redirect(
      303,
      `/login?redirectTo=${encodeURIComponent(url.pathname)}`,
    );
  }
  return { invitationId: params.invitationId };
};
