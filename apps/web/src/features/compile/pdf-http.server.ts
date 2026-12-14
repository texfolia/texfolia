import { servePdfLink } from "#/features/compile/pdf-link";
import type { WebHttpHandler } from "#/lib/web-request.server";

// A build's PDF behind a short-lived signed link (MCP get_pdf). The signature
// is the credential, so this route needs no session.

export const handlers: Record<"GET", WebHttpHandler<"projectId" | "jobId">> = {
  GET: ({ request, params, context }) =>
    servePdfLink({
      request,
      db: context.db,
      secret: process.env.BETTER_AUTH_SECRET!,
      projectId: params.projectId,
      jobId: params.jobId,
    }),
};
