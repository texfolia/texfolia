import type { UIMessage } from "@tanstack/ai-react";

/** The change that a tool call made, if its result names one. */
export function changeIdOf(result: unknown) {
  let value = result;
  if (typeof value === "string")
    try {
      value = JSON.parse(value);
    } catch {
      return undefined;
    }
  return value instanceof Object &&
    "changeId" in value &&
    typeof value.changeId === "string"
    ? value.changeId
    : undefined;
}

/** What each reply changed, by the id of the last message in that reply. */
export function changesByReply(messages: readonly UIMessage[]) {
  const replies = new Map<string, string[]>();
  let reply: { lastId?: string; changeIds: string[] } = { changeIds: [] };
  for (const { id, role, parts } of messages) {
    if (role === "user") reply = { changeIds: [] };
    if (role !== "assistant") continue;
    const found = parts.flatMap((part) =>
      part.type === "tool-result" ? (changeIdOf(part.content) ?? []) : [],
    );
    if (reply.lastId) replies.delete(reply.lastId);
    reply = { lastId: id, changeIds: [...reply.changeIds, ...found] };
    replies.set(id, reply.changeIds);
  }
  return replies;
}
