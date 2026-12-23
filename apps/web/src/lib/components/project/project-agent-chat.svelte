<script lang="ts">
  import {
    createChat,
    fetchServerSentEvents,
    type UIMessage,
  } from "@tanstack/ai-svelte";
  import { untrack } from "svelte";

  import type { AgentChatSettings } from "#lib/projects/agent-settings.ts";

  export type AgentChatApi = {
    send: (
      prompt: string,
      forwardedProps: AgentChatSettings & {
        editPolicy: string;
        activePath?: string;
      },
    ) => Promise<void>;
    stop: () => void;
    runId: () => string | null;
    setMessages: (messages: UIMessage[]) => void;
  };

  let {
    projectId,
    threadId,
    initialMessages = [],
    onMessages,
    onStreaming,
    onError,
    onReady,
    onFinish,
  }: {
    projectId: string;
    threadId: string;
    initialMessages?: UIMessage[];
    onMessages: (messages: UIMessage[]) => void;
    onStreaming: (streaming: boolean) => void;
    onError: (error: string) => void;
    onReady: (api: AgentChatApi) => void;
    onFinish: () => void;
  } = $props();

  const chat = createChat({
    connection: fetchServerSentEvents(`/api/ai/${untrack(() => projectId)}`),
    threadId: untrack(() => threadId),
    initialMessages: untrack(() => initialMessages),
    onFinish: () => onFinish(),
    onError: (cause) => {
      onError(cause.message || "Agent request failed.");
    },
  });

  $effect(() => {
    onMessages([...chat.messages]);
    onStreaming(chat.isLoading);
    if (chat.error) onError(chat.error.message || "Agent request failed.");
  });

  $effect(() => {
    onReady({
      send: async (prompt, forwardedProps) => {
        chat.updateForwardedProps(forwardedProps);
        await chat.sendMessage(prompt);
      },
      stop: () => {
        chat.stop();
      },
      runId: () => chat.runId,
      setMessages: (messages) => {
        chat.setMessages(messages);
      },
    });
  });
</script>
