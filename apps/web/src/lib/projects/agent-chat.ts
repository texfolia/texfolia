import { ChatClient, fetchServerSentEvents } from "@tanstack/ai-react";

import {
  type AgentRequest,
  readOnlyPermissions,
} from "#lib/projects/agent-settings.ts";

/** Asks the agent for a commit message, in a private chat of its own. */
export async function suggestCommitMessage(projectId: string) {
  const client = new ChatClient({
    connection: fetchServerSentEvents(`/api/ai/${projectId}`),
    threadId: crypto.randomUUID(),
    forwardedProps: {
      title: "Commit message suggestion",
      mode: "review",
      visibility: "private",
      permissions: readOnlyPermissions,
    } satisfies AgentRequest,
  });
  try {
    await client.sendMessage(
      "Use git_status and git_diff to inspect what is about to be committed: the staged changes, or every change if none is staged. Return only a concise Git commit message.",
    );
    if (client.getError()) throw client.getError();
    const reply = client.getMessages().at(-1);
    const parts = reply?.role === "assistant" ? reply.parts : [];
    // Anything said before the last tool call is not the message.
    const answer = parts.slice(
      parts.findLastIndex(({ type }) => type.startsWith("tool-")) + 1,
    );
    const message = answer
      .flatMap((part) => (part.type === "text" ? [part.content] : []))
      .join("")
      .trim();
    if (!message) throw new Error("The agent did not suggest a message.");
    return message;
  } finally {
    client.dispose();
  }
}
