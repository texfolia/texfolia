import { getSessionCookie } from "better-auth/cookies";
import * as v from "valibot";

import {
  readAccountSettings,
  saveAccountSettings,
} from "~/data/settings/account-settings.server";
import type {
  WebHttpHandler,
  WebRequestContext,
} from "~/lib/web-request.server";

import { settingsSchema } from "./settings.schema";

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
    return Response.json(await readAccountSettings(context.db, userId), {
      headers: { "Cache-Control": "no-store" },
    });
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
    return Response.json(parsed.output, {
      headers: { "Cache-Control": "no-store" },
    });
  },
};
