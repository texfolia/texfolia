import { env as serverEnv } from "~/server-env";
import { serveSynctexLink } from "~/server/compile/pdf-link";
import type { WebHttpHandler } from "~/server/web-request.server";

// A build's SyncTeX file behind a short-lived signed link (MCP read_compile_logs
// and get_pdf with includeSynctex). The signature is the credential, so this
// route needs no session.

export const handlers: Record<"GET", WebHttpHandler<"projectId" | "jobId">> = {
  GET: ({ request, params, context }) =>
    serveSynctexLink({
      request,
      db: context.db,
      secret: serverEnv.BETTER_AUTH_SECRET,
      projectId: params.projectId,
      jobId: params.jobId,
    }),
};
