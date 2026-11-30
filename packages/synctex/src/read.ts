import { type SyncTexOptions, SyncTexParser } from "./parse.js";
import type { SyncTex } from "./synctex.js";

export type ReadSyncTexOptions = SyncTexOptions & {
  /** Stops reading and rejects with the signal's reason when aborted. */
  signal?: AbortSignal;
};

/**
 * Parses a whole SyncTeX file that is already in memory. Gzip-compressed
 * bytes must be decompressed first; use `readSyncTex` for those.
 */
export function parseSyncTex(
  content: string | Uint8Array,
  options?: SyncTexOptions,
): SyncTex {
  const parser = new SyncTexParser(options);
  parser.push(
    typeof content === "string" ? new TextEncoder().encode(content) : content,
  );
  return parser.finish();
}

/**
 * Reads a `.synctex.gz` or `.synctex` file, parsing while it streams in.
 * Gzip is detected from the content and decompressed with the platform's
 * `DecompressionStream`.
 */
export async function readSyncTex(
  source: Blob | Response | ReadableStream<Uint8Array> | Uint8Array,
  options: ReadSyncTexOptions = {},
): Promise<SyncTex> {
  const { signal } = options;
  signal?.throwIfAborted();
  const parser = new SyncTexParser(options);
  let stream: ReadableStream<Uint8Array>;
  if (source instanceof Uint8Array)
    stream = new ReadableStream({
      start(controller) {
        controller.enqueue(source);
        controller.close();
      },
    });
  else if (source instanceof Blob) stream = source.stream();
  else if (source instanceof Response) {
    if (!source.body) return parser.finish();
    stream = source.body;
  } else stream = source;
  const reader = (await sniffGzip(stream, signal)).getReader();
  const abort = () => void reader.cancel(signal?.reason).catch(() => {});
  signal?.addEventListener("abort", abort, { once: true });
  try {
    for (;;) {
      const { value, done } = await reader.read();
      signal?.throwIfAborted();
      if (done) break;
      parser.push(value);
    }
    return parser.finish();
  } catch (error) {
    await reader.cancel(error).catch(() => {});
    throw error;
  } finally {
    signal?.removeEventListener("abort", abort);
    reader.releaseLock();
  }
}

// Reads until the first two bytes are known, then returns a stream that
// replays them, decompressed when they are gzip's magic number.
async function sniffGzip(
  stream: ReadableStream<Uint8Array>,
  signal: AbortSignal | undefined,
) {
  const reader = stream.getReader();
  const head: Uint8Array[] = [];
  let length = 0;
  let done = false;
  while (length < 2) {
    const next = await reader.read();
    signal?.throwIfAborted();
    if (next.done) {
      done = true;
      break;
    }
    head.push(next.value);
    length += next.value.byteLength;
  }
  const bytes = head.flatMap((chunk) => [...chunk.subarray(0, 2)]);
  const replay = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of head) controller.enqueue(chunk);
      if (done) controller.close();
    },
    async pull(controller) {
      const next = await reader.read();
      if (next.done) controller.close();
      else controller.enqueue(next.value);
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
  return bytes[0] === 0x1f && bytes[1] === 0x8b
    ? replay.pipeThrough(
        new DecompressionStream("gzip") as unknown as TransformStream<
          Uint8Array,
          Uint8Array
        >,
      )
    : replay;
}
