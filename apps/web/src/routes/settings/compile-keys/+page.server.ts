import { fail } from "@sveltejs/kit";
import { and, desc, eq } from "drizzle-orm";

import { apikey } from "#lib/server/db/schema.ts";

import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals }) => {
  const keys = await locals.db
    .select({
      id: apikey.id,
      name: apikey.name,
      start: apikey.start,
      createdAt: apikey.createdAt,
    })
    .from(apikey)
    .where(eq(apikey.referenceId, locals.user!.id))
    .orderBy(desc(apikey.createdAt));

  return {
    keys: keys.map((k) => ({
      id: k.id,
      name: k.name ?? "Unnamed key",
      start: k.start ?? "tf_...",
      createdAt: k.createdAt.toISOString(),
    })),
  };
};

export const actions: Actions = {
  create: async ({ request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const form = await request.formData();
    const name = String(form.get("name") || "").trim();
    if (!name) return fail(400, { error: "Key name is required" });

    const created = await (
      locals.auth.api as unknown as {
        createApiKey(input: {
          body: { name: string; userId: string; prefix?: string };
        }): Promise<{ key: string }>;
      }
    ).createApiKey({
      body: { name, userId: locals.user.id, prefix: "tf_compile_" },
    });
    return { createdKey: created.key };
  },

  revoke: async ({ request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const form = await request.formData();
    const id = String(form.get("id") || "");
    if (!id) return fail(400, { error: "Missing key id" });
    await locals.db
      .delete(apikey)
      .where(and(eq(apikey.id, id), eq(apikey.referenceId, locals.user.id)));
    return { revoked: true };
  },
};
