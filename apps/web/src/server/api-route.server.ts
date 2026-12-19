import { getRequestEvent } from "@solidjs/web";
import type { APIEvent } from "filesystem-routing/api";

import type { WebHttpHandler } from "~/server/web-request.server";

/**
 * Serves a feature's request handler as an API route export, with the
 * request's database and auth from `locals.web` and its path params decoded.
 */
export function apiRoute<Param extends string = never>(
  handler: WebHttpHandler<Param>,
) {
  return (event: APIEvent) => {
    const context = getRequestEvent()?.locals.web;
    if (!context) throw new Error("API route ran before the web middleware.");
    const params: Record<string, string> = {};
    for (const [name, raw] of Object.entries(event.params ?? {})) {
      try {
        params[name] = decodeURIComponent(raw);
      } catch {
        return new Response(null, { status: 400 });
      }
    }
    return handler({
      request: event.request,
      context,
      params,
    });
  };
}
