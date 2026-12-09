import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import * as v from "valibot";

import { projectIdSchema } from "#/lib/projects/project.schema";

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
      operation: ({ userId, payer }) =>
        assistantConfiguration({
          db: context.db,
          userId,
          payer,
          config: aiConfig(),
        }),
    });
  });

export const saveAssistantPreferences = createServerFn({ method: "POST" })
  .validator(
    v.object({ ...projectIdSchema.entries, preferences: aiPreferencesSchema }),
  )
  .handler(async ({ context, data }) => {
    const { assistantRequest } = await import("./assistant.server");
    const { updateAiPreferences } = await import("./chat.server");
    const { aiConfig } = await import("./gateway.server");
    return assistantRequest({
      request: getRequest(),
      projectId: data.projectId,
      context,
      sameOrigin: true,
      operation: ({ userId, payer }) =>
        updateAiPreferences({
          db: context.db,
          userId,
          payer,
          config: aiConfig(),
          body: data.preferences,
        }),
    });
  });

export const listProjectAssistantThreads = createServerFn({ method: "GET" })
  .validator(
    v.object({
      ...projectIdSchema.entries,
      limit: v.optional(v.pipe(v.number(), v.integer(), v.gtValue(0))),
    }),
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
  .validator(v.object({ ...projectIdSchema.entries, threadId: v.string() }))
  .handler(async ({ context, data }) => {
    const { assistantRequest } = await import("./assistant.server");
    const { readAssistantThread } = await import("./threads.server");
    return assistantRequest({
      request: getRequest(),
      projectId: data.projectId,
      context,
      operation: ({ userId }) => {
        if (!v.safeParse(v.pipe(v.string(), v.uuid()), data.threadId).success)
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
  .validator(
    v.object({ ...projectIdSchema.entries, action: threadActionSchema }),
  )
  .handler(async ({ context, data }) => {
    const { assistantRequest } = await import("./assistant.server");
    const { manageAssistantThread } = await import("./threads.server");
    return assistantRequest({
      request: getRequest(),
      projectId: data.projectId,
      context,
      sameOrigin: true,
      operation: ({ userId, canWrite }) =>
        manageAssistantThread(
          context.db,
          data.projectId,
          userId,
          data.action,
          canWrite,
        ),
    });
  });

export const cancelProjectAssistantRun = createServerFn({ method: "POST" })
  .validator(v.object({ ...projectIdSchema.entries, threadId: v.string() }))
  .handler(async ({ context, data }) => {
    const { assistantRequest } = await import("./assistant.server");
    const { cancelAssistantRun } = await import("./chat.server");
    return assistantRequest({
      request: getRequest(),
      projectId: data.projectId,
      context,
      sameOrigin: true,
      operation: (access) =>
        cancelAssistantRun({
          db: context.db,
          projectId: data.projectId,
          threadId: data.threadId,
          access,
        }),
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
      operation: ({ userId, payer }) =>
        reconcileAssistant({ db: context.db, userId, payer }),
    });
  });

export const generateCommitMessage = createServerFn({ method: "POST" })
  .validator(projectIdSchema)
  .handler(async ({ context, data }) => {
    const { assistantRequest } = await import("./assistant.server");
    const { runAssistant } = await import("./chat.server");
    const request = getRequest();
    const { projectId } = data;
    return assistantRequest({
      request,
      projectId,
      context,
      sameOrigin: true,
      operation: (access) =>
        runAssistant({
          db: context.db,
          request,
          projectId,
          access,
          purpose: "commit-message",
        }),
    });
  });
