import type { WebHttpHandler } from "~/server/web-request.server";

import { agentRequest } from "./agent.server";
import { cancelAgentRun, runAgent, streamAgentRun } from "./chat.server";

export const handlers: Record<
  "GET" | "POST" | "DELETE",
  WebHttpHandler<"projectId">
> = {
  GET: ({ request, params: { projectId }, context }) => {
    const url = new URL(request.url);
    const threadId = url.searchParams.get("threadId") ?? "";
    const after = Number(url.searchParams.get("after") ?? "0") || 0;
    return agentRequest({
      request,
      projectId,
      context,
      operation: (access) =>
        streamAgentRun({
          db: context.db,
          projectId,
          threadId,
          after,
          access,
        }),
    });
  },
  POST: ({ request, params: { projectId }, context }) =>
    agentRequest({
      request,
      projectId,
      context,
      sameOrigin: true,
      operation: (access) =>
        runAgent({ db: context.db, request, projectId, access }),
    }),
  DELETE: ({ request, params: { projectId }, context }) => {
    const url = new URL(request.url);
    const threadId = url.searchParams.get("threadId") ?? "";
    return agentRequest({
      request,
      projectId,
      context,
      sameOrigin: true,
      operation: (access) =>
        cancelAgentRun({
          db: context.db,
          projectId,
          threadId,
          access,
        }),
    });
  },
};
