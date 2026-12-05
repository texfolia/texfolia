import { createFileRoute } from "@tanstack/react-router";

import { serveOAuthMetadata } from "#/lib/mcp/metadata.server";

// OAuth discovery for MCP clients (RFC 8414 and RFC 9728) lives at the
// origin's root, outside /api/auth.
export const Route = createFileRoute("/.well-known/$")({
  server: {
    handlers: {
      GET: ({ request, context }) => serveOAuthMetadata(request, context.auth),
    },
  },
});
