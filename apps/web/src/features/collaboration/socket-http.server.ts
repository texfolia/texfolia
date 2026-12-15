import { env } from "cloudflare:workers";
import * as v from "valibot";

import {
  maxNameLength,
  documentIdSchema,
} from "~/features/collaboration/protocol";
import { requestPrincipal } from "~/lib/auth/request-principal.server";
import type { WebHttpHandler } from "~/lib/web-request.server";

export const handlers: Record<"GET", WebHttpHandler<"projectId">> = {
  GET: async ({ request, context, params }) => {
    const principal = await requestPrincipal({
      request,
      auth: context.auth,
      db: context.db,
      projectId: params.projectId,
    });
    if (!principal) return new Response("Unauthorized", { status: 401 });
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
      return new Response("WebSocket required", { status: 426 });
    if (new URL(request.url).origin !== request.headers.get("Origin"))
      return new Response("Invalid origin", { status: 403 });
    const parsed = v.safeParse(v.pipe(v.string(), v.uuid()), params.projectId);
    if (!parsed.success)
      return new Response("Project not found", { status: 404 });
    const searchParams = new URL(request.url).searchParams;
    const nodeId = searchParams.get("nodeId");
    const clientId = Number(searchParams.get("clientId"));
    if (
      nodeId !== null &&
      (!v.is(documentIdSchema, nodeId) ||
        !searchParams.has("clientId") ||
        !Number.isSafeInteger(clientId) ||
        clientId < 0 ||
        clientId > 0xffffffff)
    )
      return new Response("Invalid document", { status: 400 });
    // Construct the internal session here; never forward identity headers from clients.
    // Project access is verified once inside the Durable Object.
    const headers = new Headers({ Upgrade: "websocket" });
    headers.set(
      "X-Collaboration-Session",
      JSON.stringify({
        ...(nodeId ? { file: { nodeId, clientId } } : {}),
        projectId: parsed.output,
        userId: principal.userId,
        name: principal.name.slice(0, maxNameLength),
      }),
    );
    return env.COLLABORATION.getByName(parsed.output).fetch(
      new Request(request.url, { headers }),
    );
  },
};
