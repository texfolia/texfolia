import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";

import {
  maxNameLength,
  multiplexCollaborationProtocol,
  protocolSearchParam,
} from "#/lib/collaboration/protocol";

// The WebSocket for the signed-in user's settings.json and keybindings.json.
export const Route = createFileRoute("/api/account/settings")({
  server: {
    handlers: {
      GET: async ({ request, context }) => {
        const session = await context.auth.api.getSession({
          headers: request.headers,
          // As for project rooms: a socket outlasts the cached session, and an
          // upgrade response cannot set a cookie.
          query: { disableCookieCache: true, disableRefresh: true },
        });
        if (!session) return new Response("Unauthorized", { status: 401 });
        if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
          return new Response("WebSocket required", { status: 426 });
        if (new URL(request.url).origin !== request.headers.get("Origin"))
          return new Response("Invalid origin", { status: 403 });
        if (
          new URL(request.url).searchParams.get(protocolSearchParam) !==
          multiplexCollaborationProtocol
        )
          return new Response("Unsupported protocol", { status: 400 });
        const headers = new Headers({ Upgrade: "websocket" });
        headers.set(
          "X-Account-Session",
          JSON.stringify({
            userId: session.user.id,
            name: session.user.name.slice(0, maxNameLength),
          }),
        );
        return env.ACCOUNT_SETTINGS.getByName(session.user.id).fetch(
          new Request(request.url, { headers }),
        );
      },
    },
  },
});
