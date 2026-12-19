import { env } from "cloudflare:workers";

import { publicCompile } from "~/server/compile/public.server";
import type { WebHttpHandler } from "~/server/web-request.server";

export const handlers: Record<"POST", WebHttpHandler> = {
  POST: ({ request, context }) => publicCompile(request, context, env),
};
