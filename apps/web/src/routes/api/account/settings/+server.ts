import { error, json } from "@sveltejs/kit";
import { eq, sql } from "drizzle-orm";
import * as v from "valibot";

import { appearanceCookie } from "#lib/editor/themes/theme-cookie.ts";
import { user } from "#lib/server/db/schema.ts";
import { parseSettings } from "#lib/settings/settings.schema.ts";

import type { RequestHandler } from "./$types";

const section = v.optional(v.record(v.string(), v.unknown()));
const patchSchema = v.object({
  editor: section,
  compile: section,
  spelling: section,
  appearance: section,
  ai: section,
});

export const GET: RequestHandler = async ({ locals }) => {
  if (!locals.user) throw error(401, "Unauthorized");
  const [row] = await locals.db
    .select({ settings: user.settings })
    .from(user)
    .where(eq(user.id, locals.user.id))
    .limit(1);
  return json({ settings: parseSettings(row?.settings) });
};

export const PATCH: RequestHandler = async ({ request, locals }) => {
  if (!locals.user) throw error(401, "Unauthorized");
  const parsed = v.safeParse(
    patchSchema,
    await request.json().catch(() => null),
  );
  if (!parsed.success) error(400, "Invalid settings payload");
  const patch = parsed.output;
  const userId = locals.user.id;
  const merged = await locals.db.transaction(async (tx) => {
    const [row] = await tx
      .select({ settings: user.settings })
      .from(user)
      .where(eq(user.id, userId))
      .for("update");
    const current = parseSettings(row?.settings);
    const next = parseSettings({
      editor: { ...current.editor, ...patch.editor },
      compile: { ...current.compile, ...patch.compile },
      spelling: { ...current.spelling, ...patch.spelling },
      appearance: { ...current.appearance, ...patch.appearance },
      ai: { ...current.ai, ...patch.ai },
    });

    await tx
      .update(user)
      .set({
        settings: sql`coalesce(${user.settings}, '{}'::jsonb) || ${JSON.stringify(next)}::jsonb`,
      })
      .where(eq(user.id, userId));
    return next;
  });

  const headers = new Headers();
  if (patch.appearance) {
    headers.append("Set-Cookie", appearanceCookie(merged.appearance));
  }

  return json({ settings: merged }, { headers });
};

export const PUT = PATCH;
