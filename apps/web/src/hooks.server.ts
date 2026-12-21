import { building } from "$app/env";
import {
  ARTIFACTS_BUCKET,
  DATABASE_URL,
  R2_ACCESS_KEY_ID,
  R2_ACCOUNT_ID,
  R2_SECRET_ACCESS_KEY,
  SOURCES_BUCKET,
} from "$app/env/private";
import type { Handle } from "@sveltejs/kit/hooks";
import { svelteKitHandler } from "better-auth/svelte-kit";
import { env } from "cloudflare:workers";

import { createAuth } from "#lib/server/auth.ts";
import { createDb } from "#lib/server/db/index.ts";
import { OAUTH_CLIENT_POST_PATHS } from "#lib/server/mcp/oauth-paths.ts";
import { resolveBuckets } from "#lib/server/storage.ts";

const OAUTH_WELL_KNOWN_PATHS = new Set([
  "/.well-known/oauth-authorization-server/api/auth",
  "/api/auth/.well-known/openid-configuration",
  "/.well-known/oauth-protected-resource",
  "/.well-known/oauth-protected-resource/mcp",
]);

export const handle: Handle = async ({ event, resolve }) => {
  const bindings = building ? undefined : env;
  event.locals.bindings = bindings;
  const connectionString =
    bindings?.HYPERDRIVE?.connectionString ?? DATABASE_URL;
  const db = createDb(connectionString);
  const auth = createAuth(db, bindings);
  const { sources, artifacts } = resolveBuckets(bindings, {
    ARTIFACTS_BUCKET,
    R2_ACCESS_KEY_ID,
    R2_ACCOUNT_ID,
    R2_SECRET_ACCESS_KEY,
    SOURCES_BUCKET,
  });

  event.locals.db = db;
  event.locals.auth = auth;
  event.locals.sources = sources;
  event.locals.artifacts = artifacts;

  try {
    const clientPost =
      event.request.method === "POST" &&
      !event.request.headers.has("cookie") &&
      OAUTH_CLIENT_POST_PATHS.includes(event.url.pathname);
    if (
      !building &&
      (OAUTH_WELL_KNOWN_PATHS.has(event.url.pathname) || clientPost)
    ) {
      return await auth.handler(event.request);
    }

    if (!building) {
      const session = await auth.api.getSession({
        headers: event.request.headers,
      });
      if (session) {
        event.locals.session = session.session;
        event.locals.user = session.user;
      }
    }

    const response = await svelteKitHandler({ event, resolve, auth, building });
    if (response.status === 101) return response;
    response.headers.set("X-Content-Type-Options", "nosniff");
    response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
    response.headers.set("X-Frame-Options", "SAMEORIGIN");
    return response;
  } finally {
    await db.$client.end();
  }
};
