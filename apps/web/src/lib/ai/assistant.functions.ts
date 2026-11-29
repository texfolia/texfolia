import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";

import { projectIdSchema } from "#/lib/projects";

import { AiError, aiPreferencesSchema } from "./schema";
import { threadActionSchema } from "./threads";

export const getAssistantConfiguration = createServerFn({ method: "GET" })
  .validator(projectIdSchema)
  .handler(async ({ context, data }) => {
    const { assistantRequest } = await import("./assistant.server");
    const { assistantConfiguration } = await import("./chat.server");
    const { aiConfig } = await import("./gateway.server");
    return assistantRequest({
      request: getRequest(),
      projectId: data.projectId,
      context,
      operation: ({ userId }) =>
        assistantConfiguration({ db: context.db, userId, config: aiConfig() }),
    });
  });

export const saveAssistantPreferences = createServerFn({ method: "POST" })
  .validator(projectIdSchema.extend({ preferences: aiPreferencesSchema }))
  .handler(async ({ context, data }) => {
    const { assistantRequest } = await import("./assistant.server");
    const { updateAiPreferences } = await import("./chat.server");
    const { aiConfig } = await import("./gateway.server");
    return assistantRequest({
      request: getRequest(),
      projectId: data.projectId,
      context,
      sameOrigin: true,
      operation: ({ userId }) =>
        updateAiPreferences({
          db: context.db,
          userId,
          config: aiConfig(),
          body: data.preferences,
        }),
    });
  });

export const listProjectAssistantThreads = createServerFn({ method: "GET" })
  .validator(
    projectIdSchema.extend({ limit: z.number().int().positive().optional() }),
  )
  .handler(async ({ context, data }) => {
    const { assistantRequest } = await import("./assistant.server");
    const { listAssistantThreads } = await import("./threads.server");
    return assistantRequest({
      request: getRequest(),
      projectId: data.projectId,
      context,
      operation: ({ userId }) =>
        listAssistantThreads(context.db, data.projectId, userId, data.limit),
    });
  });

export const getProjectAssistantThread = createServerFn({ method: "GET" })
  .validator(projectIdSchema.extend({ threadId: z.string() }))
  .handler(async ({ context, data }) => {
    const { assistantRequest } = await import("./assistant.server");
    const { readAssistantThread } = await import("./threads.server");
    return assistantRequest({
      request: getRequest(),
      projectId: data.projectId,
      context,
      operation: ({ userId }) => {
        if (!z.uuid().safeParse(data.threadId).success)
          throw new AiError("Chat not found.", 404);
        return readAssistantThread(
          context.db,
          data.projectId,
          userId,
          data.threadId,
        );
      },
    });
  });

export const changeProjectAssistantThread = createServerFn({ method: "POST" })
  .validator(projectIdSchema.extend({ action: threadActionSchema }))
  .handler(async ({ context, data }) => {
    const { assistantRequest } = await import("./assistant.server");
    const { manageAssistantThread } = await import("./threads.server");
    return assistantRequest({
      request: getRequest(),
      projectId: data.projectId,
      context,
      sameOrigin: true,
      operation: ({ userId }) =>
        manageAssistantThread(context.db, data.projectId, userId, data.action),
    });
  });

export const refreshAssistantUsage = createServerFn({ method: "POST" })
  .validator(projectIdSchema)
  .handler(async ({ context, data }) => {
    const { assistantRequest, reconcileAssistant } =
      await import("./assistant.server");
    return assistantRequest({
      request: getRequest(),
      projectId: data.projectId,
      context,
      sameOrigin: true,
      operation: ({ userId }) => reconcileAssistant({ db: context.db, userId }),
    });
  });

export const generateCommitMessage = createServerFn({ method: "POST" })
  .validator(projectIdSchema)
  .handler(async ({ context, data }) => {
    const { assistantRequest, runAssistant } =
      await import("./assistant.server");
    const request = getRequest();
    const { projectId } = data;
    return assistantRequest({
      request,
      projectId,
      context,
      sameOrigin: true,
      operation: (access) =>
        runAssistant({ request, projectId, access, purpose: "commit-message" }),
    });
  });
