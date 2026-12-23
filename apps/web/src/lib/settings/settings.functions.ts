import { createServerFn } from "@tanstack/react-start";
import { setCookie } from "@tanstack/react-start/server";
import { eq } from "drizzle-orm";
import * as v from "valibot";

import { themeCookie } from "#lib/editor/themes/theme-cookie.ts";
import { RequestError } from "#lib/request-error.ts";
import { agentCatalog } from "#lib/server/agent/catalog.ts";
import type { Db } from "#lib/server/db/index.ts";
import { user } from "#lib/server/db/schema.ts";
import { requireUser } from "#lib/server/projects/request.ts";

import {
  maxPersonalWords,
  parseSettings,
  personalWordSchema,
  type Settings,
  settingsPatchSchema,
} from "./settings.schema.ts";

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
    if (!row) throw new RequestError(401, "Unauthorized");
    const settings = change(parseSettings(row.settings));
    await tx.update(user).set({ settings }).where(eq(user.id, userId));
    return settings;
  });
}

/** Changes the given settings and returns all of them. */
export const updateSettings = createServerFn({ method: "POST" })
  .validator(settingsPatchSchema)
  .handler(async ({ context, data: patch }) => {
    const { id: userId } = requireUser(context);
    if (patch.ai?.defaultModel) {
      const models = await agentCatalog();
      if (!models.some(({ id }) => id === patch.ai?.defaultModel))
        throw new RequestError(400, "Choose an available Workers AI model");
    }

    const settings = await changeSettings(context.db, userId, (current) => ({
      editor: { ...current.editor, ...patch.editor },
      compile: { ...current.compile, ...patch.compile },
      spelling: { ...current.spelling, ...patch.spelling },
      appearance: patch.appearance ?? current.appearance,
      ai: { ...current.ai, ...patch.ai },
    }));

    if (patch.appearance)
      setCookie(themeCookie, JSON.stringify(settings.appearance), {
        path: "/",
        httpOnly: false,
        sameSite: "lax",
        maxAge: 31_536_000,
      });
    return settings;
  });

/** Adds a word to the personal dictionary, or removes it. */
export const changeDictionary = createServerFn({ method: "POST" })
  .validator(v.object({ word: personalWordSchema, known: v.boolean() }))
  .handler(({ context, data: { word, known } }) =>
    changeSettings(context.db, requireUser(context).id, (settings) => {
      const words = new Set(settings.spelling.words);
      if (known) words.add(word);
      else words.delete(word);
      if (words.size > maxPersonalWords)
        throw new RequestError(
          400,
          `Your dictionary can hold ${maxPersonalWords} words`,
        );
      const sorted = [...words].sort((a, b) => a.localeCompare(b));
      return { ...settings, spelling: { ...settings.spelling, words: sorted } };
    }),
  );
