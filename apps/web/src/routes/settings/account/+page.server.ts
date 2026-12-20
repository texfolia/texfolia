import { fail } from "@sveltejs/kit";
import { eq } from "drizzle-orm";

import { user } from "#lib/server/db/schema.ts";

import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals }) => {
  const [profile] = await locals.db
    .select({ name: user.name })
    .from(user)
    .where(eq(user.id, locals.user!.id));
  return { profileName: profile?.name ?? "" };
};

export const actions: Actions = {
  updateProfile: async ({ request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const form = await request.formData();
    const name = String(form.get("name") || "").trim();
    if (!name) return fail(400, { error: "Name is required" });
    await locals.auth.api.updateUser({
      headers: request.headers,
      body: { name },
    });
    return { saved: true };
  },
};
