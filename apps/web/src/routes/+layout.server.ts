import { eq } from "drizzle-orm";

import { initialAppearance } from "#lib/editor/themes/theme-cookie.ts";
import { user } from "#lib/server/db/schema.ts";
import {
  defaultSettings,
  parseSettings,
} from "#lib/settings/settings.schema.ts";

import type { LayoutServerLoad } from "./$types";

export const load: LayoutServerLoad = async ({ locals, request }) => {
  const cookieAppearance = initialAppearance(
    request.headers.get("cookie") ?? "",
  );

  if (!locals.user) {
    return {
      user: null,
      settings: {
        ...defaultSettings,
        appearance: cookieAppearance,
      },
    };
  }

  const [row] = await locals.db
    .select({ settings: user.settings })
    .from(user)
    .where(eq(user.id, locals.user.id))
    .limit(1);

  const settings = parseSettings(row?.settings);

  return {
    user: locals.user,
    settings,
  };
};
