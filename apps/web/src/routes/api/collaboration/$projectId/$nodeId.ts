import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import * as v from "valibot";

import {
  collaborationProtocol,
  documentIdSchema,
  maxNameLength,
  peopleSearchParam,
  protocolSearchParam,
} from "#/lib/collaboration/protocol";
import { requestPrincipal } from "#/lib/request-principal.server";

export const Route = createFileRoute("/api/collaboration/$projectId/$nodeId")({
  server: {
    handlers: {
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
        const searchParams = new URL(request.url).searchParams;
        const parsed = v.safeParse(
          v.object({
            projectId: v.pipe(v.string(), v.uuid()),
            nodeId: documentIdSchema,
            clientId: v.pipe(
              v.unknown(),
              v.toNumber(),
              v.integer(),
              v.minValue(0),
              v.maxValue(0xffffffff),
            ),
          }),
          {
            ...params,
            clientId: searchParams.get("clientId"),
          },
        );
        if (!parsed.success)
          return new Response("File not found", { status: 404 });
        // Construct the internal session here; never forward identity headers from clients.
        // Project and file access is verified once inside the Durable Object.
        const headers = new Headers({ Upgrade: "websocket" });
        headers.set(
          "X-Collaboration-Session",
          JSON.stringify({
            ...parsed.output,
            userId: principal.userId,
            name: principal.name.slice(0, maxNameLength),
            awareness: null,
            // Older tabs still speak base64 JSON; the room asks them to reload.
            binary:
              searchParams.get(protocolSearchParam) === collaborationProtocol,
            people: searchParams.get(peopleSearchParam) === "1",
          }),
        );
        return env.COLLABORATION.getByName(params.projectId).fetch(
          new Request(request.url, { headers }),
        );
      },
    },
  },
});
