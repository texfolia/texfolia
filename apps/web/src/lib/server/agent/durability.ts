import {
  memoryStream,
  resumeServerSentEventsResponse,
  type StreamChunk,
  type StreamDurability,
  toServerSentEventsResponse,
} from "@tanstack/ai";
import { durableStream } from "@tanstack/ai-durable-stream";
import { waitUntil } from "cloudflare:workers";

type Run = {
  request: Request;
  bindings: App.Locals["bindings"];
  threadId: string;
};

/** Clients choose run IDs, so the thread keeps one chat from naming another's log. */
function durableRun(
  { request, threadId }: Run,
  streams: Pick<Fetcher, "fetch">,
) {
  return durableStream(request, {
    streamPrefix: `chat-runs/${threadId}`,
    // Bun's global types add `preconnect` to `typeof fetch`.
    fetch: streams.fetch.bind(streams) as typeof fetch,
  });
}

export function resumeRun(run: Run) {
  const streams = run.bindings?.DURABLE_STREAMS;
  return streams
    ? resumeServerSentEventsResponse({ adapter: durableRun(run, streams) })
    : resumeServerSentEventsResponse({ adapter: memoryStream(run.request) });
}

/**
 * Streams a run to the caller and to its log. The Worker stays alive until the
 * log closes, so a reader who reconnects sees how the run ended.
 */
export function streamRun(run: Run, events: AsyncIterable<StreamChunk>) {
  const streams = run.bindings?.DURABLE_STREAMS;
  return streams
    ? respond(durableRun(run, streams), events)
    : respond(memoryStream(run.request), events);
}

function respond<Offset extends string>(
  log: StreamDurability<Offset>,
  events: AsyncIterable<StreamChunk>,
) {
  const closed = Promise.withResolvers<void>();
  waitUntil(closed.promise);
  return toServerSentEventsResponse(events, {
    durability: {
      adapter: {
        ...log,
        close: () => log.close().finally(closed.resolve),
      },
    },
  });
}
