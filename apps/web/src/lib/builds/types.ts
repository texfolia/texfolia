import {
  type EngineTiming,
  type planSchema,
  unknownEngineTiming,
} from "@texfolia/contracts";
import type { SavedOutput } from "@texfolia/contracts/compiler";
import type { z } from "zod";

import type { BuildInput } from "./build-input";
import type { LivePdf } from "./live-pdf";

export const maxProjectBytes = 10 * 1024 * 1024;

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public log = "",
    public timing: EngineTiming = unknownEngineTiming,
    public retryAfter?: number,
    // The failure's log, which the compiler saved.
    public files: SavedOutput[] = [],
  ) {
    super(message);
  }
}

export class EngineError extends Error {
  constructor(
    cause: unknown,
    public timing: EngineTiming,
  ) {
    super(
      cause instanceof Error ? cause.message : "The compiler request failed",
      { cause },
    );
  }
}

// Build artifacts and results.
export interface ObjectStore {
  // The size is that of the whole object, and is known before the body is read.
  open(
    key: string,
    offset?: number,
  ): Promise<{ size: number; body: ReadableStream<Uint8Array> } | null>;
  create(key: string, value: string | Uint8Array): Promise<boolean>;
  // Writes exactly `size` bytes as they arrive. `saved` is false when `create`
  // is set and the object already exists.
  upload(
    key: string,
    size: number,
    options: { create: boolean },
  ): { body: WritableStream<Uint8Array>; saved: Promise<boolean> };
  remove(key: string): Promise<void>;
  keys(prefix: string, before?: number): AsyncIterable<string>;
}

export type Engine = (
  input: BuildInput,
  context: {
    jobId: string;
    userId?: string;
    timeoutMs?: number;
    attempt: number;
    plan: z.infer<typeof planSchema>;
    signal?: AbortSignal;
    clean?: boolean;
    // Hears about the PDF as soon as it starts to arrive.
    onPdf?: (pdf: LivePdf) => void;
  },
) => Promise<{
  sizeBytes: number;
  log: string;
  timing: EngineTiming;
  // Every output, already saved by the compiler.
  files: SavedOutput[];
}>;
