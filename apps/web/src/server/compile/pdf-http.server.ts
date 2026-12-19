import { env as serverEnv } from "~/server-env";
import { servePdfLink } from "~/server/compile/pdf-link";
import type { WebHttpHandler } from "~/server/web-request.server";

// A build's PDF behind a short-lived signed link (MCP get_pdf). The signature
// is the credential, so this route needs no session.

export const handlers: Record<"GET", WebHttpHandler<"projectId" | "jobId">> = {
  GET: ({ request, params, context }) =>
    servePdfLink({
      request,
      db: context.db,
      secret: serverEnv.BETTER_AUTH_SECRET,
      projectId: params.projectId,
      jobId: params.jobId,
    }),
};
