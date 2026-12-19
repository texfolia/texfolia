import { env } from "cloudflare:workers";

import { env as serverEnv } from "~/server-env";
import type { WebHttpHandler } from "~/server/web-request.server";

const notAllowed = () =>
  new Response(null, { status: 405, headers: { Allow: "POST" } });

// The remote MCP endpoint (Streamable HTTP). Each JSON-RPC message is its own
// POST, so there is no session to resume with GET or end with DELETE.

export const handlers: Record<"POST" | "GET" | "DELETE", WebHttpHandler> = {
  POST: async ({ request, context }) => {
    const { handleMcpRequest } = await import("~/server/mcp/handler.server");
    return handleMcpRequest({
      request,
      db: context.db,
      auth: context.auth,
      env,
      baseURL: serverEnv.BETTER_AUTH_URL,
      secret: serverEnv.BETTER_AUTH_SECRET,
    });
  },
  GET: notAllowed,
  DELETE: notAllowed,
};
