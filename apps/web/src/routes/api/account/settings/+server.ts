import { error, json } from "@sveltejs/kit";
import { eq } from "drizzle-orm";

import { user } from "#lib/server/db/schema.ts";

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
  return json({ settings: asRecord(row?.settings) });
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

  const next = { ...asRecord(row?.settings), ...patch };
  await locals.db
    .update(user)
    .set({ settings: next as typeof user.$inferInsert.settings })
    .where(eq(user.id, locals.user.id));

  return json({ settings: next });
};
