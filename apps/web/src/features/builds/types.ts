import type * as v from "valibot";

import type { SavedOutput } from "~/features/builds/compiler-protocol";
import type {
  Diagnostic,
  OmittedDiagnostics,
} from "~/features/compile/diagnostics-schema";
import {
  type CompilePassMode,
  type EngineTiming,
  type planSchema,
  unknownEngineTiming,
} from "~/features/compile/telemetry-schema";

import type { BuildInput } from "./build-input";
import type { LivePdf } from "./live-pdf";

// What the compiler read in a build's whole log.
export type LogDiagnostics = {
  diagnostics: Diagnostic[];
  omittedDiagnostics: OmittedDiagnostics;
};

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public log = "",
    public timing: EngineTiming = unknownEngineTiming,
    public retryAfter?: number,
    // The failure's log, which the compiler saved.
    public files: SavedOutput[] = [],
    // Absent for failures the compiler didn't get to read a log for.
    public parsed?: LogDiagnostics,
    public inlineFailure?: {
      rawLog?: ReadableStream<Uint8Array>;
      exitCode?: number;
    },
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
  remove(key: string): Promise<void>;
  keys(prefix: string, before?: number): AsyncIterable<string>;
}

export type Engine<Input = BuildInput> = (
  input: Input,
  context: {
    jobId: string;
    userId?: string;
    timeoutMs?: number;
    /** Compile time the build's admission reserved, for its first attempt. */
    reservation?: { id: string; timeoutMs: number };
    attempt: number;
    plan: v.InferOutput<typeof planSchema>;
    signal?: AbortSignal;
    clean?: boolean;
    fast?: boolean;
    /** SOURCE_DATE_EPOCH for TeX, so equal sources make equal PDF bytes. */
    sourceDateEpoch?: number;
    // Hears about the PDF as soon as it starts to arrive.
    onPdf?: (pdf: LivePdf) => void;
  },
) => Promise<{
  sizeBytes: number;
  log: string;
  diagnostics: Diagnostic[];
  omittedDiagnostics: OmittedDiagnostics;
  timing: EngineTiming;
  passMode?: CompilePassMode;
  needsConvergence?: boolean;
  pdfSha256?: string;
  // Every output, already saved by the compiler.
  files: SavedOutput[];
}>;
