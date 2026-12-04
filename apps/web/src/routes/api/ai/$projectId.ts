import { createFileRoute } from "@tanstack/react-router";

import { assistantRequest } from "#/lib/ai/assistant.server";
import { runAssistant } from "#/lib/ai/chat.server";

export const Route = createFileRoute("/api/ai/$projectId")({
  server: {
    handlers: {
      POST: ({ request, params: { projectId }, context }) =>
        assistantRequest({
          request,
          projectId,
          context,
          sameOrigin: true,
          operation: (access) => runAssistant({ request, projectId, access }),
        }),
    },
  },
});
