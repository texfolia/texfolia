import {
  GITHUB_CLIENT_ID,
  GITLAB_CLIENT_ID,
  GOOGLE_CLIENT_ID,
  MICROSOFT_CLIENT_ID,
} from "$app/env/private";
import { redirect } from "@sveltejs/kit";

import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals, url }) => {
  const redirectTo = url.searchParams.get("redirectTo") || "/projects";
  const safeRedirect =
    redirectTo.startsWith("/") && !redirectTo.startsWith("//")
      ? redirectTo
      : "/projects";

  if (locals.user) {
    throw redirect(303, safeRedirect);
  }

  const providers = [
    GITHUB_CLIENT_ID ? { id: "github" as const, label: "GitHub" } : null,
    GOOGLE_CLIENT_ID ? { id: "google" as const, label: "Google" } : null,
    GITLAB_CLIENT_ID ? { id: "gitlab" as const, label: "GitLab" } : null,
    MICROSOFT_CLIENT_ID
      ? { id: "microsoft" as const, label: "Microsoft" }
      : null,
  ].filter((p): p is NonNullable<typeof p> => p !== null);

  return { redirectTo: safeRedirect, providers };
};
