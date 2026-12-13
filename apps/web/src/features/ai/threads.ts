import * as v from "valibot";

export const storedMessageSchema = v.object({
  id: v.pipe(v.string(), v.minLength(1), v.maxLength(200)),
  role: v.picklist(["user", "assistant"]),
  parts: v.array(
    v.variant("type", [
      v.object({ type: v.literal("text"), content: v.string() }),
      v.object({
        type: v.literal("thinking"),
        content: v.string(),
        stepId: v.optional(v.string()),
        signature: v.optional(v.string()),
        redacted: v.optional(v.boolean()),
      }),
      v.object({
        type: v.literal("tool-call"),
        id: v.string(),
        name: v.string(),
        arguments: v.string(),
        input: v.optional(v.unknown()),
        output: v.optional(v.unknown()),
        state: v.picklist([
          "awaiting-input",
          "input-streaming",
          "input-complete",
          "approval-requested",
          "approval-responded",
          "complete",
          "error",
        ]),
      }),
      v.object({
        type: v.literal("tool-result"),
        toolCallId: v.string(),
        content: v.string(),
        state: v.picklist(["streaming", "complete", "error"]),
        error: v.optional(v.string()),
      }),
    ]),
  ),
});
export type StoredMessage = v.InferOutput<typeof storedMessageSchema>;
export const threadVisibilitySchema = v.picklist(["private", "shared"]);
export type ThreadVisibility = v.InferOutput<typeof threadVisibilitySchema>;
export const threadModeSchema = v.picklist(["edit", "research", "review"]);
export type ThreadMode = v.InferOutput<typeof threadModeSchema>;
export const findingKindSchema = v.picklist(["research", "review"]);
export type FindingKind = v.InferOutput<typeof findingKindSchema>;
export const findingSourceSchema = v.object({
  label: v.pipe(v.string(), v.minLength(1), v.maxLength(300)),
  url: v.optional(v.pipe(v.string(), v.maxLength(2000))),
  doi: v.optional(v.pipe(v.string(), v.maxLength(200))),
  arxivId: v.optional(v.pipe(v.string(), v.maxLength(100))),
  isbn: v.optional(v.pipe(v.string(), v.maxLength(50))),
  bibtex: v.optional(v.pipe(v.string(), v.maxLength(8000))),
  quote: v.optional(v.pipe(v.string(), v.maxLength(2000))),
});
export type FindingSource = v.InferOutput<typeof findingSourceSchema>;
export const activeRunSchema = v.object({
  runId: v.string(),
  startedBy: v.nullable(v.string()),
  startedByName: v.optional(v.nullable(v.string())),
  startedAt: v.string(),
});
export type ActiveRun = v.InferOutput<typeof activeRunSchema>;
export const threadSchema = v.object({
  id: v.pipe(v.string(), v.uuid()),
  title: v.string(),
  model: v.nullable(v.string()),
  visibility: v.optional(threadVisibilitySchema, "private"),
  mode: v.optional(threadModeSchema, "edit"),
  ownerId: v.optional(v.string()),
  ownerName: v.optional(v.nullable(v.string())),
  activeRun: v.optional(v.nullable(activeRunSchema), null),
  updatedAt: v.string(),
});
export type AssistantThread = v.InferOutput<typeof threadSchema>;
/** How many more chats the history list loads at a time. */
export const threadPageSize = 50;
export const threadListSchema = v.object({
  threads: v.array(threadSchema),
  more: v.boolean(),
});
export const threadHistorySchema = v.object({
  thread: threadSchema,
  messages: v.array(storedMessageSchema),
});
export const threadActionSchema = v.variant("kind", [
  v.object({
    kind: v.literal("create"),
    title: v.optional(
      v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(200)),
      "New chat",
    ),
    visibility: v.optional(threadVisibilitySchema, "private"),
    mode: v.optional(threadModeSchema, "edit"),
  }),
  v.object({
    kind: v.literal("rename"),
    id: v.pipe(v.string(), v.uuid()),
    title: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(200)),
  }),
  v.object({ kind: v.literal("delete"), id: v.pipe(v.string(), v.uuid()) }),
  v.object({
    kind: v.literal("model"),
    id: v.pipe(v.string(), v.uuid()),
    model: v.nullable(v.pipe(v.string(), v.minLength(1), v.maxLength(200))),
  }),
  v.object({
    kind: v.literal("visibility"),
    id: v.pipe(v.string(), v.uuid()),
    visibility: threadVisibilitySchema,
  }),
  v.object({
    kind: v.literal("mode"),
    id: v.pipe(v.string(), v.uuid()),
    mode: threadModeSchema,
  }),
]);

/**
 * The server keeps each thread's history, so the browser sends only the
 * newest message instead of resending the whole thread every turn.
 */
function latestMessageFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  if (typeof init?.body !== "string") return fetch(input, init);
  const body = JSON.parse(init.body) as unknown;
  if (
    body &&
    typeof body === "object" &&
    "messages" in body &&
    Array.isArray(body.messages)
  )
    return fetch(input, {
      ...init,
      body: JSON.stringify({ ...body, messages: body.messages.slice(-1) }),
    });
  return fetch(input, init);
}
export const sendLatestMessage: typeof fetch = Object.assign(
  latestMessageFetch,
  { preconnect: fetch.preconnect },
);
