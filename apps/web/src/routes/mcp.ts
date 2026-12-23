import { createFileRoute } from "@tanstack/react-router";

import { handleMcpRequest } from "#lib/server/mcp/handler.ts";

export const Route = createFileRoute("/mcp")({
  server: {
    handlers: {
      GET: ({ context, request }) => handleMcpRequest(context, request),
      POST: ({ context, request }) => handleMcpRequest(context, request),
      DELETE: ({ context, request }) => handleMcpRequest(context, request),
    },
  },
});
