import { fail } from "@sveltejs/kit";
import { eq } from "drizzle-orm";

import { user } from "#lib/server/db/schema.ts";

import type { Actions } from "./$types";

export const actions: Actions = {
  updateProfile: async ({ request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const form = await request.formData();
    const name = String(form.get("name") || "").trim();
    if (!name) return fail(400, { error: "Name is required" });
    await locals.db
      .update(user)
      .set({ name })
      .where(eq(user.id, locals.user.id));
    return { saved: true };
  },
};
