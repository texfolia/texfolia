import { BETTER_AUTH_SECRET, ORIGIN } from "$app/env/private";
import { env as workerEnv } from "cloudflare:workers";

import { createAuth } from "#lib/server/auth.ts";
import { createDb } from "#lib/server/db/index.ts";

const tokenEndpoints = new Set([
  "/api/auth/oauth2/token",
  "/api/auth/oauth2/revoke",
  "/api/auth/oauth2/introspect",
]);

export async function handleOAuthClientRequest(request: Request) {
  if (
    request.method !== "POST" ||
    request.headers.has("cookie") ||
    request.headers.has("origin") ||
    !tokenEndpoints.has(new URL(request.url).pathname)
  ) {
    return;
  }

  const connection =
    workerEnv.HYPERDRIVE?.connectionString ?? workerEnv.DATABASE_URL;
  if (!connection || !ORIGIN || !BETTER_AUTH_SECRET) {
    return new Response("OAuth is unavailable", { status: 503 });
  }

  const db = createDb(connection);
  try {
    return await createAuth(db).handler(request);
  } finally {
    await db.$client.end();
  }
}
