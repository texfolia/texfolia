import { eq } from "drizzle-orm";

import { user } from "#lib/server/db/schema.ts";
import { parseSettings } from "#lib/settings/settings.schema.ts";

import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals }) => {
  const [row] = await locals.db
    .select({ settings: user.settings })
    .from(user)
    .where(eq(user.id, locals.user!.id))
    .limit(1);

  const settings = parseSettings(row?.settings);

  return {
    appearance: settings.appearance,
    editor: settings.editor,
  };
};
