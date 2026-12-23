import { building, dev } from "$app/env";
import { DATABASE_URL } from "$app/env/private";
import type { Handle } from "@sveltejs/kit/hooks";
import { isAuthPath, svelteKitHandler } from "better-auth/svelte-kit";
import { env } from "cloudflare:workers";

import { createAuth } from "#lib/server/auth.ts";
import { createDb } from "#lib/server/db/index.ts";
import { createS3Client } from "#lib/server/storage.ts";

const OAUTH_WELL_KNOWN_PATHS = new Set([
  "/.well-known/oauth-authorization-server/api/auth",
  "/api/auth/.well-known/openid-configuration",
  "/.well-known/oauth-protected-resource",
  "/.well-known/oauth-protected-resource/mcp",
]);

export const handle: Handle = async ({ event, resolve }) => {
  const connectionString = env.HYPERDRIVE?.connectionString ?? DATABASE_URL;
  if (!connectionString) throw new Error("Database connection is unavailable");
  event.locals.s3 = createS3Client();
  const db = await createDb(connectionString);
  const auth = createAuth(db);
  event.locals.bindings = env;
  event.locals.db = db;
  event.locals.auth = auth;

  try {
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
  } finally {
    // Workers close the connection with the invocation. Vite's Node server has no equivalent.
    if (dev) await db.$client.end();
  }
};
