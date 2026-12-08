import { createFileRoute } from "@tanstack/react-router";

import { hasSessionCookie } from "#/lib/auth/session-cookie";

function isGetSessionPath(url: string) {
  const { pathname } = new URL(url);
  return (
    pathname === "/api/auth/get-session" ||
    pathname === "/api/auth/get-session/"
  );
}

export const Route = createFileRoute("/api/auth/$")({
  server: {
    handlers: {
      GET: async ({ request, context }) => {
        if (isGetSessionPath(request.url) && !hasSessionCookie(request.headers))
          return new Response("null", {
            status: 200,
            headers: {
              "content-type": "application/json; charset=utf-8",
              "cache-control": "no-store",
            },
          });
        return context.auth.handler(request);
      },
      POST: async ({ request, context }) => {
        return context.auth.handler(request);
      },
    },
  },
});
