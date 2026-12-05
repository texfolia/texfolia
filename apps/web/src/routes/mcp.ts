import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";

import { handleMcpRequest } from "#/lib/mcp/handler.server";

const notAllowed = () =>
  new Response(null, { status: 405, headers: { Allow: "POST" } });

// The remote MCP endpoint (Streamable HTTP). Each JSON-RPC message is its own
// POST, so there is no session to resume with GET or end with DELETE.
export const Route = createFileRoute("/mcp")({
  server: {
    handlers: {
      POST: ({ request, context }) =>
        handleMcpRequest({
          request,
          db: context.db,
          auth: context.auth,
          env,
          baseURL: process.env.BETTER_AUTH_URL!,
          secret: process.env.BETTER_AUTH_SECRET!,
        }),
      GET: notAllowed,
      DELETE: notAllowed,
    },
  },
});
