import { env } from "cloudflare:workers";

import { publicCompile } from "#/features/compile/public.server";
import type { WebHttpHandler } from "#/lib/web-request.server";

export const handlers: Record<"POST", WebHttpHandler> = {
  POST: ({ request, context }) => publicCompile(request, context.db, env),
};
