import { query } from "@solidjs/router";
import * as v from "valibot";

import { readAssistantResponse } from "#/features/ai/assistant-client";
import {
  assistantRequest,
  reconcileAssistant,
} from "#/features/ai/assistant.server";
import {
  assistantConfiguration,
  runAssistant,
  updateAiPreferences,
} from "#/features/ai/chat.server";
import { aiConfig } from "#/features/ai/gateway.server";
import {
  aiConfigurationSchema,
  aiPreferencesSchema,
} from "#/features/ai/schema";
import {
  threadActionSchema,
  threadHistorySchema,
  threadListSchema,
} from "#/features/ai/threads";
import {
  listAssistantThreads,
  manageAssistantThread,
  readAssistantThread,
} from "#/features/ai/threads.server";
import { projectIdSchema } from "#/features/projects/project.schema";
import { requestEvent } from "#/lib/auth/session";

function assistantContext(input: string) {
  const { projectId } = v.parse(projectIdSchema, { projectId: input });
  const event = requestEvent();
  return { projectId, request: event.request, context: event.locals.web };
}

export async function readAssistantConfiguration(input: string) {
  "use server";
  const options = assistantContext(input);
  const response = await assistantRequest({
    ...options,
    operation: ({ userId, payer }) =>
      assistantConfiguration({
        db: options.context.db,
        userId,
        payer,
        config: aiConfig(),
      }),
  });
  return v.parse(
    aiConfigurationSchema,
    await readAssistantResponse(response, "Could not load the assistant."),
  );
}

export const loadAssistantConfiguration = query(
  readAssistantConfiguration,
  "assistant-config",
);

export async function readAssistantThreads(
  input: string,
  requestedLimit: number,
) {
  "use server";
  const options = assistantContext(input);
  const limit = v.parse(
    v.pipe(v.number(), v.integer(), v.gtValue(0)),
    requestedLimit,
  );
  const response = await assistantRequest({
    ...options,
    operation: ({ userId }) =>
      listAssistantThreads(
        options.context.db,
        options.projectId,
        userId,
        limit,
      ),
  });
  return v.parse(
    threadListSchema,
    await readAssistantResponse(response, "Could not load chat history."),
  );
}

export async function readAssistantHistory(
  input: string,
  requestedThread: string,
) {
  "use server";
  const options = assistantContext(input);
  const threadId = v.parse(v.pipe(v.string(), v.uuid()), requestedThread);
  const response = await assistantRequest({
    ...options,
    operation: ({ userId }) =>
      readAssistantThread(
        options.context.db,
        options.projectId,
        userId,
        threadId,
      ),
  });
  return v.parse(
    threadHistorySchema,
    await readAssistantResponse(response, "Could not open this chat."),
  );
}

export type ThreadAction = v.InferInput<typeof threadActionSchema>;

export async function changeAssistantThread(
  input: string,
  requested: ThreadAction,
) {
  "use server";
  const options = assistantContext(input);
  const action = v.parse(threadActionSchema, requested);
  const response = await assistantRequest({
    ...options,
    sameOrigin: true,
    operation: async ({ userId, canWrite }) => {
      const updated = await manageAssistantThread(
        options.context.db,
        options.projectId,
        userId,
        action,
        canWrite,
      );
      if (action.kind === "create" || action.kind === "delete") return updated;
      return readAssistantThread(
        options.context.db,
        options.projectId,
        userId,
        action.id,
      );
    },
  });
  const data = await readAssistantResponse(
    response,
    "Could not update this chat.",
  );
  return action.kind === "delete" ? null : v.parse(threadHistorySchema, data);
}

export async function changeAssistantPreferences(
  input: string,
  preferences: v.InferInput<typeof aiPreferencesSchema>,
) {
  "use server";
  const options = assistantContext(input);
  const body = v.parse(aiPreferencesSchema, preferences);
  const response = await assistantRequest({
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
    await readAssistantResponse(
      response,
      "Could not update the assistant settings.",
    ),
  );
}

export async function reconcileAssistantUsage(input: string) {
  "use server";
  const options = assistantContext(input);
  const response = await assistantRequest({
    ...options,
    sameOrigin: true,
    operation: ({ userId, payer }) =>
      reconcileAssistant({ db: options.context.db, userId, payer }),
  });
  return v.parse(
    aiConfigurationSchema,
    await readAssistantResponse(
      response,
      "Could not refresh the assistant usage.",
    ),
  );
}

export async function suggestCommitMessage(input: string) {
  "use server";
  const options = assistantContext(input);
  const response = await assistantRequest({
    ...options,
    sameOrigin: true,
    operation: (access) =>
      runAssistant({
        ...options,
        db: options.context.db,
        access,
        purpose: "commit-message",
      }),
  });
  return v.parse(
    v.object({ message: v.string() }),
    await readAssistantResponse(
      response,
      "Could not suggest a commit message.",
    ),
  ).message;
}
