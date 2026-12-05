import { createFileRoute } from "@tanstack/react-router";

import { docsLlms } from "#/lib/docs/source";

export const Route = createFileRoute("/docs/llms.txt")({
  server: {
    handlers: {
      GET: () =>
        new Response(docsLlms.index(), {
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        }),
    },
  },
});
