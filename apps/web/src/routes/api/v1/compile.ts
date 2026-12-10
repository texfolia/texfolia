import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";

import { publicCompile } from "#/lib/compile/public.server";

export const Route = createFileRoute("/api/v1/compile")({
  server: {
    handlers: {
      POST: ({ request, context }) => publicCompile(request, context.db, env),
    },
  },
});
