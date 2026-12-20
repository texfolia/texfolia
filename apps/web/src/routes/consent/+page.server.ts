import { redirect } from "@sveltejs/kit";

import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals, url }) => {
  if (!locals.user) {
    throw redirect(
      302,
      `/login?redirectTo=${encodeURIComponent(url.pathname + url.search)}`,
    );
  }
  return {
    clientName:
      url.searchParams.get("client_name") ||
      url.searchParams.get("client_id") ||
      "External App",
    scope: url.searchParams.get("scope") || "openid",
    consentCode: url.searchParams.get("consent_code") || "",
  };
};
