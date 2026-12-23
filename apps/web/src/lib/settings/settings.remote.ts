import { command, getRequestEvent } from "$app/server";
import { error } from "@sveltejs/kit";
import { eq } from "drizzle-orm";
import * as v from "valibot";

import { themeCookie } from "#lib/editor/themes/theme-cookie.ts";
import { agentCatalog } from "#lib/server/agent/catalog.ts";
import type { Db } from "#lib/server/db/index.ts";
import { user } from "#lib/server/db/schema.ts";

import {
  maxPersonalWords,
  parseSettings,
  personalWordSchema,
  type Settings,
  settingsPatchSchema,
} from "./settings.schema";

/** Changes the saved settings, one request at a time for each person. */
function changeSettings(
  db: Db,
  userId: string,
  change: (current: Settings) => Settings,
) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ settings: user.settings })
      .from(user)
      .where(eq(user.id, userId))
      .for("update");
    if (!row) error(401, "Unauthorized");
    const settings = change(parseSettings(row.settings));
    await tx.update(user).set({ settings }).where(eq(user.id, userId));
    return settings;
  });
}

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

  const { appearance } = await changeSettings(locals.db, userId, (current) => ({
    editor: { ...current.editor, ...patch.editor },
    compile: { ...current.compile, ...patch.compile },
    spelling: { ...current.spelling, ...patch.spelling },
    appearance: patch.appearance ?? current.appearance,
    ai: { ...current.ai, ...patch.ai },
  }));

  if (patch.appearance) {
    cookies.set(themeCookie, JSON.stringify(appearance), {
      path: "/",
      httpOnly: false,
      sameSite: "lax",
      maxAge: 31_536_000,
    });
  }
});

/** Adds a word to the personal dictionary, or removes it. */
export const changeDictionary = command(
  v.object({ word: personalWordSchema, known: v.boolean() }),
  async ({ word, known }) => {
    const { locals } = getRequestEvent();
    if (!locals.user) error(401, "Unauthorized");
    await changeSettings(locals.db, locals.user.id, (settings) => {
      const words = new Set(settings.spelling.words);
      if (known) words.add(word);
      else words.delete(word);
      if (words.size > maxPersonalWords)
        error(400, `Your dictionary can hold ${maxPersonalWords} words`);
      const sorted = [...words].sort((a, b) => a.localeCompare(b));
      return { ...settings, spelling: { ...settings.spelling, words: sorted } };
    });
  },
);
