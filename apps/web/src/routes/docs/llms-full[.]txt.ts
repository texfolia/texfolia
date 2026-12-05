import { createFileRoute } from "@tanstack/react-router";

import { docsLlms } from "#/lib/docs/source";

export const Route = createFileRoute("/docs/llms-full.txt")({
  server: {
    handlers: {
      GET: async () =>
        new Response(await docsLlms.full(), {
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        }),
    },
  },
});
