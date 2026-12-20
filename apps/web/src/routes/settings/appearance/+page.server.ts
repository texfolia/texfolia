import { eq } from "drizzle-orm";

import { user } from "#lib/server/db/schema.ts";

import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals }) => {
  const [row] = await locals.db
    .select({ settings: user.settings })
    .from(user)
    .where(eq(user.id, locals.user!.id))
    .limit(1);

  const raw = (row?.settings ?? {}) as Record<string, unknown>;
  const appearance = (raw.appearance ?? {}) as Record<string, unknown>;
  const scheme =
    appearance.scheme === "light" ||
    appearance.scheme === "dark" ||
    appearance.scheme === "system"
      ? appearance.scheme
      : raw.theme === "light" || raw.theme === "dark" || raw.theme === "system"
        ? raw.theme
        : "system";

  return {
    appearance: {
      scheme,
      light:
        typeof appearance.light === "string"
          ? appearance.light
          : "github-light",
      dark:
        typeof appearance.dark === "string" ? appearance.dark : "github-dark",
    },
  };
};
