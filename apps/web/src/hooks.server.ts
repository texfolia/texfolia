import { building } from "$app/env";
import * as privateEnv from "$app/env/private";
import {
  ARTIFACTS_BUCKET,
  DATABASE_URL,
  R2_ACCESS_KEY_ID,
  R2_ACCOUNT_ID,
  R2_SECRET_ACCESS_KEY,
  SOURCES_BUCKET,
} from "$app/env/private";
import { getRequestEvent } from "$app/server";
import type { Handle } from "@sveltejs/kit/hooks";
import {
  isAuthPath,
  sveltekitCookies,
  svelteKitHandler,
} from "better-auth/svelte-kit";
import { env } from "cloudflare:workers";

import { createAuth } from "#lib/server/auth.ts";
import { createDb } from "#lib/server/db/index.ts";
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
  const auth = createAuth(
    db,
    privateEnv,
    bindings,
    sveltekitCookies(getRequestEvent),
  );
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

  let streamOwnsConnection = false;
  try {
    if (!building && OAUTH_WELL_KNOWN_PATHS.has(event.url.pathname)) {
      return await auth.handler(event.request);
    }

    if (!building && !isAuthPath(event.url.href, auth.options)) {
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
    if (
      response.body &&
      response.headers.get("content-type")?.startsWith("text/event-stream")
    ) {
      const stream = new TransformStream<Uint8Array, Uint8Array>();
      const done = response.body
        .pipeTo(stream.writable)
        .catch(() => {})
        .finally(() => db.$client.end());
      streamOwnsConnection = true;
      event.platform?.ctx?.waitUntil(done);
      return new Response(stream.readable, response);
    }
    return response;
  } finally {
    if (!streamOwnsConnection) await db.$client.end();
  }
};
