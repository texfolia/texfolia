import { createFileRoute } from "@tanstack/react-router";

import { servePdfLink } from "#/lib/compile/pdf-link";

// A build's PDF behind a short-lived signed link (MCP get_pdf). The signature
// is the credential, so this route needs no session.
export const Route = createFileRoute("/api/pdf/$projectId/$jobId")({
  server: {
    handlers: {
      GET: ({ request, params, context }) =>
        servePdfLink({
          request,
          db: context.db,
          secret: process.env.BETTER_AUTH_SECRET!,
          projectId: params.projectId,
          jobId: params.jobId,
        }),
    },
  },
});
