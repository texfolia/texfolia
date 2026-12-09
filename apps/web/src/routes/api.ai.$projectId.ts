import { createFileRoute } from "@tanstack/react-router";

import { assistantRequest } from "#/lib/ai/assistant.server";
import {
  cancelAssistantRun,
  runAssistant,
  streamAssistantRun,
} from "#/lib/ai/chat.server";

export const Route = createFileRoute("/api/ai/$projectId")({
  server: {
    handlers: {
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
    },
  },
});
