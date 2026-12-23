import { createFileRoute } from "@tanstack/react-router";

/** OAuth clients look for the authorization server's metadata at the root. */
export const Route = createFileRoute("/.well-known/$")({
  server: {
    handlers: {
      GET: ({ context, request }) => context.auth.handler(request),
    },
  },
});
