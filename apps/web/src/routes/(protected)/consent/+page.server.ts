import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ url, parent }) => {
  await parent();
  return {
    clientName:
      url.searchParams.get("client_name") ||
      url.searchParams.get("client_id") ||
      "External App",
    scope: url.searchParams.get("scope") || "openid",
    consentCode: url.searchParams.get("consent_code") || "",
  };
};
