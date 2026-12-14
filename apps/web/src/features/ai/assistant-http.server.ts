import { assistantRequest } from "~/features/ai/assistant.server";
import {
  cancelAssistantRun,
  runAssistant,
  streamAssistantRun,
} from "~/features/ai/chat.server";
import type { WebHttpHandler } from "~/lib/web-request.server";

export const handlers: Record<
  "GET" | "POST" | "DELETE",
  WebHttpHandler<"projectId">
> = {
  GET: ({ request, params: { projectId }, context }) => {
    const url = new URL(request.url);
    const threadId = url.searchParams.get("threadId") ?? "";
    const after = Number(url.searchParams.get("after") ?? "0") || 0;
    return assistantRequest({
      request,
      projectId,
      context,
      operation: (access) =>
        streamAssistantRun({
          db: context.db,
          projectId,
          threadId,
          after,
          access,
        }),
    });
  },
  POST: ({ request, params: { projectId }, context }) =>
    assistantRequest({
      request,
      projectId,
      context,
      sameOrigin: true,
      operation: (access) =>
        runAssistant({ db: context.db, request, projectId, access }),
    }),
  DELETE: ({ request, params: { projectId }, context }) => {
    const url = new URL(request.url);
    const threadId = url.searchParams.get("threadId") ?? "";
    return assistantRequest({
      request,
      projectId,
      context,
      sameOrigin: true,
      operation: (access) =>
        cancelAssistantRun({
          db: context.db,
          projectId,
          threadId,
          access,
        }),
    });
  },
};
