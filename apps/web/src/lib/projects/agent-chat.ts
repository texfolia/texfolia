import { ChatClient, fetchServerSentEvents } from "@tanstack/ai-svelte";

import type { AgentChatSettings } from "#lib/projects/agent-settings.ts";

export async function collectAgentText(opts: {
  projectId: string;
  threadId: string;
  prompt: string;
  forwardedProps: AgentChatSettings & { editPolicy?: string };
}) {
  const client = new ChatClient({
    connection: fetchServerSentEvents(`/api/ai/${opts.projectId}`),
    threadId: opts.threadId,
    forwardedProps: opts.forwardedProps,
  });
  try {
    await client.sendMessage(opts.prompt);
    if (client.getError()) throw client.getError();
    return client
      .getMessages()
      .filter((message) => message.role === "assistant")
      .flatMap((message) =>
        message.parts.flatMap((part) =>
          part.type === "text" ? [part.content] : [],
        ),
      )
      .join("")
      .trim();
  } finally {
    client.dispose();
  }
}
