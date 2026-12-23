import { createStreamsHandler } from "@durable-streams/server-cloudflare";
import { durableStream } from "@tanstack/ai-durable-stream";
import { exports } from "cloudflare:workers";

/** Finished runs are read from Postgres, so their logs only serve reconnects. */
const LOG_TTL_SECONDS = 24 * 60 * 60;

/** Reached only through `runLog`, so the streams have no public address. */
const streams = createStreamsHandler({ cors: false });

/** The log of one run, a Durable Stream. */
export function runLog(
  source: Request | { runId: string },
  threadId: string,
  opts: { producerEpoch?: number } = {},
) {
  return durableStream(source, {
    ...opts,
    streamPrefix: `chat-runs/${threadId}`,
    headers: { "Stream-TTL": String(LOG_TTL_SECONDS) },
    fetch: ((input, init) =>
      streams(new Request(input, init), {
        STREAMS: exports.StreamObject,
      })) as typeof fetch,
  });
}
