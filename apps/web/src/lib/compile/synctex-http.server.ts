import { serveSynctexLink } from "~/lib/compile/pdf-link";
import type { WebHttpHandler } from "~/lib/web-request.server";
import { env as serverEnv } from "~/server-env";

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
