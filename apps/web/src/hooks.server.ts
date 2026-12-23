import { building, dev } from "$app/env";
import { getRequestEvent } from "$app/server";
import type { RequestEvent } from "@sveltejs/kit";
import type { Handle } from "@sveltejs/kit/hooks";
import {
  isAuthPath,
  sveltekitCookies,
  svelteKitHandler,
} from "better-auth/svelte-kit";
import { env } from "cloudflare:workers";

import { createAuth } from "#lib/server/auth.ts";
import { crossSiteFormResponse } from "#lib/server/csrf.ts";
import { connectDb, type Db } from "#lib/server/db/index.ts";
import { createS3Client } from "#lib/server/storage.ts";

const OAUTH_WELL_KNOWN_PATHS = new Set([
  "/.well-known/oauth-authorization-server/api/auth",
  "/api/auth/.well-known/openid-configuration",
  "/.well-known/oauth-protected-resource",
  "/.well-known/oauth-protected-resource/mcp",
]);

export const handle: Handle = async ({ event, resolve }) => {
  const forbidden = crossSiteFormResponse(event);
  if (forbidden) return forbidden;

  const db = await connectDb();
  // Workers close the connection with the invocation. Vite's Node server has
  // no equivalent, and a streamed response still needs it.
  if (!dev) return respond(event, resolve, db);
  const end = () => db.$client.end();
  try {
    const response = await respond(event, resolve, db);
    if (response.body)
      return new Response(
        response.body.pipeThrough(new TransformStream({ flush: end })),
        response,
      );
    await end();
    return response;
  } catch (error) {
    await end();
    throw error;
  }
};

async function respond(
  event: RequestEvent,
  resolve: Parameters<Handle>[0]["resolve"],
  db: Db,
) {
  event.locals.s3 = createS3Client();
  const auth = createAuth(db, [sveltekitCookies(getRequestEvent)]);
  event.locals.bindings = env;
  event.locals.db = db;
  event.locals.auth = auth;

  if (OAUTH_WELL_KNOWN_PATHS.has(event.url.pathname)) {
    return await auth.handler(event.request);
  }

  if (!isAuthPath(event.url.href, auth.options)) {
    const session = await auth.api.getSession({
      headers: event.request.headers,
    });
    event.locals.user = session?.user;
  }

  const response = await svelteKitHandler({ event, resolve, auth, building });
  if (response.status === 101) return response;
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set("X-Frame-Options", "SAMEORIGIN");
  return response;
}
