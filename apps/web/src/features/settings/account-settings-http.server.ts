import { eq } from "drizzle-orm";
import * as v from "valibot";

import { userSettings } from "#/db/schema";
import { hasSessionCookie } from "#/lib/auth/session-cookie";
import type { WebHttpHandler } from "#/lib/web-request.server";

import { parseSettings, settingsSchema } from "./settings.schema";

async function requireUserId(
  request: Request,
  auth: Parameters<WebHttpHandler>[0]["context"]["auth"],
) {
  if (!hasSessionCookie(request.headers)) return null;
  const session = await auth.api.getSession({ headers: request.headers });
  return session?.user.id ?? null;
}

export const handlers: Record<"GET" | "PUT", WebHttpHandler> = {
  GET: async ({ request, context }) => {
    const userId = await requireUserId(request, context.auth);
    if (!userId) return new Response("Unauthorized", { status: 401 });
    const [row] = await context.db
      .select({ settings: userSettings.settings })
      .from(userSettings)
      .where(eq(userSettings.userId, userId))
      .limit(1);
    return Response.json(parseSettings(row?.settings), {
      headers: { "Cache-Control": "no-store" },
    });
  },
  PUT: async ({ request, context }) => {
    const userId = await requireUserId(request, context.auth);
    if (!userId) return new Response("Unauthorized", { status: 401 });
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return new Response("Invalid JSON", { status: 400 });
    }
    const parsed = v.safeParse(settingsSchema, body);
    if (!parsed.success)
      return new Response("Invalid settings", { status: 400 });
    await context.db
      .insert(userSettings)
      .values({
        userId,
        settings: parsed.output as Record<string, unknown>,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: userSettings.userId,
        set: {
          settings: parsed.output as Record<string, unknown>,
          updatedAt: new Date(),
        },
      });
    return Response.json(parsed.output, {
      headers: { "Cache-Control": "no-store" },
    });
  },
};
