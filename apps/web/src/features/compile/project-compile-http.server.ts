import { compileHandlers } from "#/features/compile/route";
import type { WebHttpHandler } from "#/lib/web-request.server";

export const handlers: Record<
  "POST" | "GET" | "PATCH",
  WebHttpHandler<"projectId">
> = {
  POST: ({ request, params, context }) =>
    compileHandlers.POST({ request, params, context }),
  GET: ({ request, params, context }) =>
    compileHandlers.GET({ request, params, context }),
  PATCH: ({ request, params, context }) =>
    compileHandlers.PATCH({ request, params, context }),
};
