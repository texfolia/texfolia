import { createDb } from "@texfolia/db";

import { createAuth } from "../../src/lib/auth";
import { handleMcpRequest } from "../../src/lib/mcp/handler.server";
import { serveOAuthMetadata } from "../../src/lib/mcp/metadata.server";

export { ProjectCollaboration } from "../../src/lib/collaboration/room";

// The app's MCP, OAuth and discovery routes, as src/routes wires them.
export default {
  async fetch(request: Request, env: Env) {
    const db = createDb(env.HYPERDRIVE.connectionString);
    try {
      const auth = createAuth(db);
      const { pathname } = new URL(request.url);
      if (pathname.startsWith("/api/auth/")) return await auth.handler(request);
      if (pathname.startsWith("/.well-known/"))
        return await serveOAuthMetadata(request, auth);
      if (pathname === "/mcp")
        return await handleMcpRequest({
          request,
          db,
          auth,
          env,
          baseURL: process.env.BETTER_AUTH_URL!,
        });
      return new Response("Not found", { status: 404 });
    } finally {
      await db.$client.end();
    }
  },
};
