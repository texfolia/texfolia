import { error, json } from "@sveltejs/kit";
import { eq } from "drizzle-orm";

import { appearanceCookie } from "#lib/editor/themes/theme-cookie.ts";
import { user } from "#lib/server/db/schema.ts";
import { parseSettings } from "#lib/settings/settings.schema.ts";

import type { RequestHandler } from "./$types";

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object"
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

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
  const patch = (await request.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  if (!patch || typeof patch !== "object")
    throw error(400, "Invalid settings payload");

  const [row] = await locals.db
    .select({ settings: user.settings })
    .from(user)
    .where(eq(user.id, locals.user.id))
    .limit(1);

  const current = parseSettings(row?.settings);
  const merged = parseSettings({
    editor: { ...current.editor, ...asRecord(patch.editor) },
    compile: { ...current.compile, ...asRecord(patch.compile) },
    spelling: { ...current.spelling, ...asRecord(patch.spelling) },
    appearance: { ...current.appearance, ...asRecord(patch.appearance) },
  });

  await locals.db
    .update(user)
    .set({ settings: { ...asRecord(row?.settings), ...merged } })
    .where(eq(user.id, locals.user.id));

  const headers = new Headers();
  if (patch.appearance) {
    headers.append("Set-Cookie", appearanceCookie(merged.appearance));
  }

  return json({ settings: merged }, { headers });
};

export const PUT = PATCH;
