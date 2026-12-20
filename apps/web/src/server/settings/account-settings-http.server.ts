import { getSessionCookie } from "better-auth/cookies";
import * as v from "valibot";

import {
  readAccountSettings,
  saveAccountSettings,
} from "~/data/account-settings.server";
import { appearanceCookie } from "~/lib/editor/themes/theme-cookie";
import type {
  WebHttpHandler,
  WebRequestContext,
} from "~/server/web-request.server";

import {
  type Settings,
  settingsSchema,
} from "../../lib/settings/settings.schema";

function settingsResponse(settings: Settings) {
  return Response.json(settings, {
    headers: {
      "Cache-Control": "no-store",
      "Set-Cookie": appearanceCookie(settings.appearance),
    },
  });
}

async function requireUserId(request: Request, context: WebRequestContext) {
  if (!getSessionCookie(request.headers)) return null;
  const session = await context.auth.api.getSession({
    headers: request.headers,
  });
  return session?.user.id ?? null;
}

export const handlers: Record<"GET" | "PUT", WebHttpHandler> = {
  GET: async ({ request, context }) => {
    const userId = await requireUserId(request, context);
    if (!userId) return new Response("Unauthorized", { status: 401 });
    return settingsResponse(await readAccountSettings(context.db, userId));
  },
  PUT: async ({ request, context }) => {
    const userId = await requireUserId(request, context);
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
    await saveAccountSettings(context.db, userId, parsed.output);
    return settingsResponse(parsed.output);
  },
};
