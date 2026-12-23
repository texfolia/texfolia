import { memoryStream } from "@tanstack/ai";
import { durableStream } from "@tanstack/ai-durable-stream";

export function agentDurability(
  request: Request,
  bindings: App.Locals["bindings"],
) {
  const streams = bindings?.DURABLE_STREAMS;
  if (streams) {
    return durableStream(request, {
      streamPrefix: "chat-runs",
      fetch: ((input, init) => streams.fetch(input, init)) as typeof fetch,
    });
  }
  return memoryStream(request);
}
