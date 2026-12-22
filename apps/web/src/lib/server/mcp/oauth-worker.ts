import { type AuthEnvironment, createAuth } from "#lib/server/auth.ts";
import { createDb } from "#lib/server/db/index.ts";

import type { CloudflareBindings } from "../../../app";

const tokenEndpoints = new Set([
  "/api/auth/oauth2/token",
  "/api/auth/oauth2/revoke",
  "/api/auth/oauth2/introspect",
]);

export async function handleOAuthClientRequest(
  request: Request,
  env: CloudflareBindings & AuthEnvironment,
) {
  if (
    request.method !== "POST" ||
    request.headers.has("cookie") ||
    request.headers.has("origin") ||
    !tokenEndpoints.has(new URL(request.url).pathname)
  ) {
    return;
  }

  const connection = env.HYPERDRIVE?.connectionString ?? env.DATABASE_URL;
  if (!connection || !env.ORIGIN || !env.BETTER_AUTH_SECRET) {
    return new Response("OAuth is unavailable", { status: 503 });
  }

  const db = createDb(connection);
  try {
    return await createAuth(db, env, env).handler(request);
  } finally {
    await db.$client.end();
  }
}
