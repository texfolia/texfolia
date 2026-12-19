import * as v from "valibot";

import {
  listAgentThreads,
  manageAgentThread,
  readAgentThread,
} from "~/data/agent-threads.server";
import { readAgentResponse } from "~/lib/agent/agent-client";
import { aiConfigurationSchema, aiPreferencesSchema } from "~/lib/agent/schema";
import {
  threadActionSchema,
  threadHistorySchema,
  threadListSchema,
} from "~/lib/agent/threads";
import { requestEvent } from "~/lib/auth/session";
import { projectIdSchema } from "~/lib/projects/project.schema";
import { agentRequest, reconcileAgent } from "~/server/agent/agent.server";
import {
  agentConfiguration,
  runAgent,
  updateAiPreferences,
} from "~/server/agent/chat.server";
import { aiConfig } from "~/server/agent/gateway.server";

function agentContext(input: string) {
  const { projectId } = v.parse(projectIdSchema, { projectId: input });
  const event = requestEvent();
  return { projectId, request: event.request, context: event.locals.web };
}

export async function readAgentConfiguration(input: string) {
  "use server";
  const options = agentContext(input);
  const response = await agentRequest({
    ...options,
    operation: ({ userId, payer }) =>
      agentConfiguration({
        db: options.context.db,
        userId,
        payer,
        config: aiConfig(),
      }),
  });
  return v.parse(
    aiConfigurationSchema,
    await readAgentResponse(response, "Could not load the agent."),
  );
}

export async function readAgentThreads(input: string, requestedLimit: number) {
  "use server";
  const options = agentContext(input);
  const limit = v.parse(
    v.pipe(v.number(), v.integer(), v.gtValue(0)),
    requestedLimit,
  );
  const response = await agentRequest({
    ...options,
    operation: ({ userId }) =>
      listAgentThreads(options.context.db, options.projectId, userId, limit),
  });
  return v.parse(
    threadListSchema,
    await readAgentResponse(response, "Could not load chat history."),
  );
}

export async function readAgentHistory(input: string, requestedThread: string) {
  "use server";
  const options = agentContext(input);
  const threadId = v.parse(v.pipe(v.string(), v.uuid()), requestedThread);
  const response = await agentRequest({
    ...options,
    operation: ({ userId }) =>
      readAgentThread(options.context.db, options.projectId, userId, threadId),
  });
  return v.parse(
    threadHistorySchema,
    await readAgentResponse(response, "Could not open this chat."),
  );
}

export type ThreadAction = v.InferInput<typeof threadActionSchema>;

export async function changeAgentThread(
  input: string,
  requested: ThreadAction,
) {
  "use server";
  const options = agentContext(input);
  const action = v.parse(threadActionSchema, requested);
  const response = await agentRequest({
    ...options,
    sameOrigin: true,
    operation: async ({ userId, canReview, canWrite }) => {
      const updated = await manageAgentThread(
        options.context.db,
        options.projectId,
        userId,
        action,
        canWrite,
        canReview,
      );
      if (action.kind === "create" || action.kind === "delete") return updated;
      return readAgentThread(
        options.context.db,
        options.projectId,
        userId,
        action.id,
      );
    },
  });
  const data = await readAgentResponse(response, "Could not update this chat.");
  return action.kind === "delete" ? null : v.parse(threadHistorySchema, data);
}

export async function changeAgentPreferences(
  input: string,
  preferences: v.InferInput<typeof aiPreferencesSchema>,
) {
  "use server";
  const options = agentContext(input);
  const body = v.parse(aiPreferencesSchema, preferences);
  const response = await agentRequest({
    ...options,
    sameOrigin: true,
    operation: ({ userId, payer }) =>
      updateAiPreferences({
        db: options.context.db,
        userId,
        payer,
        config: aiConfig(),
        body,
      }),
  });
  return v.parse(
    aiConfigurationSchema,
    await readAgentResponse(response, "Could not update the agent settings."),
  );
}

export async function reconcileAgentUsage(input: string) {
  "use server";
  const options = agentContext(input);
  const response = await agentRequest({
    ...options,
    sameOrigin: true,
    operation: ({ userId, payer }) =>
      reconcileAgent({ db: options.context.db, userId, payer }),
  });
  return v.parse(
    aiConfigurationSchema,
    await readAgentResponse(response, "Could not refresh the agent usage."),
  );
}

export async function suggestCommitMessage(input: string) {
  "use server";
  const options = agentContext(input);
  const response = await agentRequest({
    ...options,
    sameOrigin: true,
    operation: (access) =>
      runAgent({
        ...options,
        db: options.context.db,
        access,
        purpose: "commit-message",
      }),
  });
  return v.parse(
    v.object({ message: v.string() }),
    await readAgentResponse(response, "Could not suggest a commit message."),
  ).message;
}
