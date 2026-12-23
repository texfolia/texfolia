import type { UIMessage } from "@tanstack/ai-svelte";

import type {
  AgentMessage,
  AgentProposal,
} from "#lib/components/project/agent-panel.svelte";

export type AgentTurn = {
  id: string;
  clientRunId: string;
  owned: boolean;
  prompt: string;
  reply?: {
    text?: string;
    proposals?: AgentProposal[];
    tools?: AgentMessage["tools"];
    error?: string;
  };
  status: "running" | "succeeded" | "failed" | "aborted";
};

export function turnsToUiMessages(turns: AgentTurn[]): UIMessage[] {
  return turns.flatMap((turn) => [
    {
      id: `${turn.id}:user`,
      role: "user" as const,
      parts: [{ type: "text" as const, content: turn.prompt }],
    },
    {
      id: turn.id,
      role: "assistant" as const,
      parts: [
        {
          type: "text" as const,
          content:
            turn.reply?.text ||
            (turn.status === "aborted"
              ? "Run stopped."
              : (turn.reply?.error ?? "")),
        },
      ],
    },
  ]);
}

export function agentMessagesFromUi(
  messages: ReadonlyArray<UIMessage>,
  turns: AgentTurn[] = [],
): AgentMessage[] {
  const replies = new Map(turns.map((turn) => [turn.id, turn.reply]));
  return messages.flatMap((message) => {
    if (message.role !== "user" && message.role !== "assistant") return [];
    const text = message.parts
      .flatMap((part) => (part.type === "text" ? [part.content] : []))
      .join("");
    const tools = message.parts.flatMap((part) => {
      if (part.type !== "tool-call") return [];
      const result = message.parts.find(
        (entry) => entry.type === "tool-result" && entry.toolCallId === part.id,
      );
      return [
        {
          id: part.id,
          name: part.name,
          result:
            result && result.type === "tool-result"
              ? typeof result.content === "string"
                ? result.content
                : JSON.stringify(result.content ?? "")
              : undefined,
        },
      ];
    });
    const stored = replies.get(message.id);
    return [
      {
        id: message.id,
        role: message.role,
        content: text,
        tools: tools.length ? tools : stored?.tools,
        proposals: stored?.proposals,
      },
    ];
  });
}
