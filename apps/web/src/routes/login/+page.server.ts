import { redirect } from "@sveltejs/kit";

import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals, url }) => {
  const destination = url.searchParams.get("redirectTo");
  const target = destination?.startsWith("/")
    ? URL.parse(destination, url.origin)
    : null;
  const safeRedirect =
    target?.origin === url.origin ? target.href : "/projects";

  if (locals.user) {
    throw redirect(303, safeRedirect);
  }

  const providers = [
    { id: "github", label: "GitHub" },
    { id: "google", label: "Google" },
    { id: "gitlab", label: "GitLab" },
    { id: "microsoft", label: "Microsoft" },
  ] as const;

  return {
    redirectTo: safeRedirect,
    providers: providers.filter(
      ({ id }) => locals.auth.options.socialProviders[id],
    ),
  };
};
