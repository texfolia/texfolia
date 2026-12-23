import {
  chat,
  chatParamsFromRequest,
  EventType,
  resumeServerSentEventsResponse,
  type StreamChunk,
  type StreamDurability,
  type TextOptions,
  toolDefinition,
  toServerSentEventsResponse,
} from "@tanstack/ai";
import {
  memoryPersistence,
  reconstructChat,
  withPersistence,
} from "@tanstack/ai-persistence";
import { BaseTextAdapter } from "@tanstack/ai/adapters";

export const stepUsage = {
  promptTokens: 1000,
  completionTokens: 500,
  totalTokens: 1500,
};

/** The text of a response up to and including `text`, and its last event ID. */
export async function readUntil(response: Response, text: string) {
  const reader = response
    .body!.pipeThrough(new TextDecoderStream())
    .getReader();
  let seen = "";
  while (!seen.includes(text)) {
    const { done, value } = await reader.read();
    if (done) throw new Error(`The response ended without ${text}`);
    seen += value;
  }
  const lastEventId = [...seen.matchAll(/^id: ?(.+)$/gm)].at(-1)?.[1];
  return { lastEventId, leave: () => reader.cancel() };
}

type Step = (options: TextOptions) => AsyncIterable<StreamChunk>;

/** Replies in process with one scripted step per model call. */
export class ScriptedModel extends BaseTextAdapter<
  string,
  Record<string, unknown>,
  readonly ["text"],
  never
> {
  readonly name = "scripted";
  /** What each model call was given. */
  readonly requests: TextOptions[] = [];

  constructor(private steps: Step[]) {
    super({}, "scripted");
  }

  get calls() {
    return this.requests.length;
  }

  chatStream(options: TextOptions) {
    const step = this.steps[this.requests.push(options) - 1];
    if (!step) throw new Error("The run called the model too many times");
    return step(options);
  }

  structuredOutput(): never {
    throw new Error("The agent does not use structured output");
  }
}

/** A step that calls one tool. */
export function callTool(
  name: string,
  input: object,
  toolCallId: string,
): Step {
  return async function* ({ threadId, runId = "" }) {
    yield { type: EventType.RUN_STARTED, threadId, runId };
    yield {
      type: EventType.TOOL_CALL_START,
      toolCallId,
      toolCallName: name,
    };
    yield {
      type: EventType.TOOL_CALL_ARGS,
      toolCallId,
      delta: JSON.stringify(input),
    };
    yield { type: EventType.TOOL_CALL_END, toolCallId };
    yield {
      type: EventType.RUN_FINISHED,
      threadId,
      runId,
      finishReason: "tool_calls",
      usage: stepUsage,
    };
  };
}

/** A step that answers in pieces, each once `gate` lets it. */
export function say(
  pieces: string[],
  gate?: (piece: number, signal: AbortSignal) => Promise<unknown> | undefined,
) {
  return async function* ({ threadId, runId = "", request }: TextOptions) {
    const messageId = crypto.randomUUID();
    yield { type: EventType.RUN_STARTED, threadId, runId } as const;
    yield {
      type: EventType.TEXT_MESSAGE_START,
      messageId,
      role: "assistant",
    } as const;
    for (const [index, delta] of pieces.entries()) {
      await gate?.(index, request!.signal!);
      yield {
        type: EventType.TEXT_MESSAGE_CONTENT,
        messageId,
        delta,
      } as const;
    }
    yield { type: EventType.TEXT_MESSAGE_END, messageId } as const;
    yield {
      type: EventType.RUN_FINISHED,
      threadId,
      runId,
      finishReason: "stop",
      usage: stepUsage,
    } as const;
  };
}

/**
 * TanStack AI's own server with a scripted model and nothing stored outside
 * memory, for tests of the chat panel. Edits ask for approval and do nothing.
 */
export function scriptedServer(steps: Step[]) {
  const model = new ScriptedModel(steps);
  const persistence = memoryPersistence();
  const applied: unknown[] = [];
  const edit = toolDefinition({
    name: "edit_file",
    description: "Change passages of a text file.",
    inputSchema: {
      type: "object",
      properties: { path: { type: "string" }, edits: { type: "array" } },
      required: ["path", "edits"],
    },
    needsApproval: true,
  }).server(async (input) => {
    applied.push(input);
    return { ok: true };
  });
  return {
    model,
    /** The input of every edit that was approved. */
    applied,
    handle: async (request: Request) => {
      if (request.method === "GET")
        return reconstructChat(persistence, request);
      const { threadId, runId, messages, resume, parentRunId } =
        await chatParamsFromRequest(request);
      return toServerSentEventsResponse(
        chat({
          adapter: model,
          threadId,
          runId,
          parentRunId,
          messages,
          resume,
          tools: [edit],
          middleware: [withPersistence(persistence)],
        }),
      );
    },
  };
}

/** Streams one scripted run through a log, as the agent runtime does. */
export function streamThrough<Offset extends string>(
  log: StreamDurability<Offset>,
  run: { model: ScriptedModel; threadId: string; runId: string },
) {
  const abortController = new AbortController();
  return toServerSentEventsResponse(
    chat({
      adapter: run.model,
      threadId: run.threadId,
      runId: run.runId,
      messages: [{ role: "user", content: "Hello" }],
      abortController,
    }),
    { abortController, durability: { adapter: log } },
  );
}

/** Everything a reader gets from a log until its run is over. */
export function followLog<Offset extends string>(
  log: StreamDurability<Offset>,
) {
  return resumeServerSentEventsResponse({ adapter: log }).text();
}
