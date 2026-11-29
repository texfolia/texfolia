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
export const threadSchema = v.object({
  id: v.pipe(v.string(), v.uuid()),
  title: v.string(),
  model: v.nullable(v.string()),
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
