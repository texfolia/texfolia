import { env, waitUntil } from "cloudflare:workers";

import { createDb } from "#/db";
import { checkHealth } from "#/lib/health";
import type { WebHttpHandler } from "#/lib/web-request.server";

export const handlers: Record<"GET", WebHttpHandler> = {
  GET: async () => {
    // Not the request's connection, which would hold the response until a
    // query without an answer ends.
    const db = createDb(env.HYPERDRIVE.connectionString);
    const response = await checkHealth(() => db.execute("select 1"));
    waitUntil(db.$client.end());
    return response;
  },
};
