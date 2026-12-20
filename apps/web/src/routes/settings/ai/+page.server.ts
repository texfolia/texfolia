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
  const ai = (raw.ai ?? {}) as Record<string, unknown>;

  return {
    defaultModel: typeof ai.defaultModel === "string" ? ai.defaultModel : "",
  };
};
