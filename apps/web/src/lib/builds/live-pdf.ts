import { maxPdfBytes } from "@texfolia/contracts";

/**
 * A PDF on its way to storage. It keeps every byte that has arrived, so a
 * viewer that joins after the first bytes, or reads slowly, still gets the
 * whole PDF from memory and never waits for storage. All viewers share one
 * copy, which the size limit bounds, held only while something refers to it.
 */
export class LivePdf {
  private chunks: Uint8Array[] = [];
  private written = 0;
  private state: "open" | "complete" | "failed" = "open";
  private failure: unknown;
  private waiting = new Set<() => void>();

  write(bytes: Uint8Array) {
    if (this.state !== "open") return;
    if (this.written + bytes.byteLength > maxPdfBytes) {
      this.fail(new Error("The PDF exceeds 20 MiB"));
      return;
    }
    this.written += bytes.byteLength;
    // The archive reuses its buffers.
    this.chunks.push(bytes.slice());
    this.wake();
  }

  /** The whole PDF arrived. */
  complete() {
    if (this.state !== "open") return;
    this.state = "complete";
    this.wake();
  }

  fail(cause: unknown) {
    if (this.state !== "open") return;
    this.state = "failed";
    this.failure = cause;
    this.chunks = [];
    this.wake();
  }

  private wake() {
    const waiting = this.waiting;
    this.waiting = new Set();
    for (const resolve of waiting) resolve();
  }

  /** The PDF from its first byte, then each byte as it arrives. */
  read(): ReadableStream<Uint8Array> {
    let next = 0;
    let cancelled = false;
    let waiting: (() => void) | undefined;
    return new ReadableStream<Uint8Array>(
      {
        pull: async (controller) => {
          while (!cancelled) {
            // A PDF cut short errors its viewers instead of ending.
            if (this.state === "failed") throw this.failure;
            const chunk = this.chunks[next];
            if (chunk) {
              next++;
              controller.enqueue(chunk);
              return;
            }
            if (this.state === "complete") {
              controller.close();
              return;
            }
            await new Promise<void>((resolve) => {
              waiting = resolve;
              this.waiting.add(resolve);
            });
            waiting = undefined;
          }
        },
        cancel: () => {
          cancelled = true;
          if (!waiting) return;
          this.waiting.delete(waiting);
          waiting();
        },
      },
      { highWaterMark: 0 },
    );
  }
}
