import { durableStream } from "@tanstack/ai-durable-stream";

/** Finished runs are read from Postgres, so their logs only serve reconnects. */
const LOG_TTL_SECONDS = 24 * 60 * 60;

/** The log of one run in the Durable Streams Worker. */
export function runLog(
  source: Request | { runId: string },
  streams: Pick<Fetcher, "fetch">,
  threadId: string,
  opts: { producerEpoch?: number } = {},
) {
  return durableStream(source, {
    ...opts,
    streamPrefix: `chat-runs/${threadId}`,
    headers: { "Stream-TTL": String(LOG_TTL_SECONDS) },
    // Bun's global types add `preconnect` to `typeof fetch`.
    fetch: streams.fetch.bind(streams) as typeof fetch,
  });
}
