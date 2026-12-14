import { createDb } from "#/db";

import {
  servePdfLink,
  serveSynctexLink,
} from "../../src/features/compile/pdf-link";
import { handleMcpRequest } from "../../src/features/mcp/handler.server";
import { serveOAuthMetadata } from "../../src/features/mcp/metadata.server";
import { createAuth } from "../../src/lib/auth/auth";

export { ProjectCollaboration } from "../../src/features/collaboration/room";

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
      const pdf = /^\/api\/pdf\/([^/]+)\/([^/]+)$/.exec(pathname);
      if (pdf)
        return await servePdfLink({
          request,
          db,
          secret: process.env.BETTER_AUTH_SECRET!,
          projectId: pdf[1]!,
          jobId: pdf[2]!,
        });
      const synctex = /^\/api\/synctex\/([^/]+)\/([^/]+)$/.exec(pathname);
      if (synctex)
        return await serveSynctexLink({
          request,
          db,
          secret: process.env.BETTER_AUTH_SECRET!,
          projectId: synctex[1]!,
          jobId: synctex[2]!,
        });
      if (pathname === "/mcp")
        return await handleMcpRequest({
          request,
          db,
          auth,
          env,
          baseURL: process.env.BETTER_AUTH_URL!,
          secret: process.env.BETTER_AUTH_SECRET!,
        });
      return new Response("Not found", { status: 404 });
    } finally {
      await db.$client.end();
    }
  },
};
