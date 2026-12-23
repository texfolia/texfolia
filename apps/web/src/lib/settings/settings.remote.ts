import { command, getRequestEvent } from "$app/server";
import { error } from "@sveltejs/kit";
import { eq } from "drizzle-orm";

import { themeCookie } from "#lib/editor/themes/theme-cookie.ts";
import { agentCatalog } from "#lib/server/agent/catalog.ts";
import { user } from "#lib/server/db/schema.ts";

import { parseSettings, settingsPatchSchema } from "./settings.schema";

export const updateSettings = command(settingsPatchSchema, async (patch) => {
  const { cookies, locals } = getRequestEvent();
  if (!locals.user) error(401, "Unauthorized");
  const userId = locals.user.id;
  if (patch.ai?.defaultModel) {
    const models = await agentCatalog();
    if (!models.some(({ id }) => id === patch.ai?.defaultModel)) {
      error(400, "Choose an available Workers AI model");
    }
  }

  const appearance = await locals.db.transaction(async (tx) => {
    const [row] = await tx
      .select({ settings: user.settings })
      .from(user)
      .where(eq(user.id, userId))
      .for("update");
    if (!row) error(401, "Unauthorized");

    const current = parseSettings(row.settings);
    const settings = {
      editor: { ...current.editor, ...patch.editor },
      compile: { ...current.compile, ...patch.compile },
      spelling: { ...current.spelling, ...patch.spelling },
      appearance: patch.appearance ?? current.appearance,
      ai: patch.ai ?? current.ai,
    };
    await tx.update(user).set({ settings }).where(eq(user.id, userId));
    return settings.appearance;
  });

  if (patch.appearance) {
    cookies.set(themeCookie, JSON.stringify(appearance), {
      path: "/",
      httpOnly: false,
      sameSite: "lax",
      maxAge: 31_536_000,
    });
  }
});
