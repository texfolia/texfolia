import * as v from "valibot";

import { maxPdfBytes } from "#/features/builds/build-schema";
import {
  type ArchiveSink,
  collectEntry,
  readArchive,
} from "#/features/builds/compiler-archive";
import {
  diagnosticSchema,
  omittedDiagnosticsSchema,
} from "#/features/compile/diagnostics-schema";
import { compileEngineSchema } from "#/features/compile/engines";
import {
  compilePassModeSchema,
  engineTimingSchema,
} from "#/features/compile/telemetry-schema";
import {
  maxProjectFiles,
  sourcePathSchema,
} from "#/features/projects/path-policy";

export const maxCompileTimeoutMs = 300_000;
export const compileArchiveType = "application/x-tar";
// The PDF and archive overhead.
const maxResponseBytes = 24 * 1024 * 1024;
const maxRawLogBytes = 40 * 1024 * 1024 + 2;
// The log (at most 512 KiB), its diagnostics (at most 1,000) and up to 1,024
// saved outputs.
const maxResultBytes = 4 * 1024 * 1024;

export const compileHeaders = {
  id: "X-Compile-Id",
  timeoutMs: "X-Compile-Timeout-Ms",
  priority: "X-Compile-Priority",
  affinity: "X-Compile-Affinity",
  placement: "X-Compile-Placement",
  /** Timing of a compile that sent no result.json; others carry it there. */
  timing: "X-Compile-Timing",
  exitCode: "X-Compile-Exit-Code",
} as const;

export const compileIdSchema = v.pipe(
  v.string(),
  v.regex(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/),
);
const headerInt = (min: number, max: number) =>
  v.pipe(
    v.string(),
    v.regex(/^\d+$/),
    v.transform(Number),
    v.integer(),
    v.minValue(min),
    v.maxValue(max),
  );

/** Everything about a compile besides what to build, carried in headers. */
export const compileOptionsSchema = v.object({
  /** Names the compile for cancelling, and the folder its outputs are saved in. */
  id: compileIdSchema,
  timeoutMs: headerInt(1, maxCompileTimeoutMs),
  /** Only orders waiting compiles; higher goes first. */
  priority: headerInt(0, 9),
});
export type CompileOptions = v.InferOutput<typeof compileOptionsSchema>;

/**
 * One saved source: its object key names its hash, and an empty key a text
 * file that was never saved.
 */
export const compileSourceSchema = v.object({
  path: v.string(),
  key: v.string(),
  size: v.pipe(v.number(), v.integer(), v.minValue(0)),
});
export type CompileSource = v.InferOutput<typeof compileSourceSchema>;

/**
 * Every saved source of a project, as the app read it. The compiler has no
 * other way to list a project.
 */
export const compileSourcesSchema = v.pipe(
  v.array(compileSourceSchema),
  v.maxLength(maxProjectFiles),
);

/** What to build: a project as it is saved. */
const compileJobOptions = {
  projectId: compileIdSchema,
  engine: compileEngineSchema,
  mainFile: v.string(),
  /** Ignore the build cache. */
  clean: v.optional(v.boolean()),
  /** Run a single TeX pass reusing cached auxiliary files when available. */
  fast: v.optional(v.boolean()),
  /**
   * Seconds since the Unix epoch, for SOURCE_DATE_EPOCH: TeX writes it as the
   * PDF's dates and derives its /ID from it, so the same sources make the same
   * bytes. Date macros like \today still read the clock.
   */
  sourceDateEpoch: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
};

export const compileJobSchema = v.object({
  ...compileJobOptions,
  sources: compileSourcesSchema,
});
export type CompileJob = v.InferOutput<typeof compileJobSchema>;

export const maxInlineSourceBytes = 10 * 1024 * 1024;
export const maxInlineRequestBytes = 16 * 1024 * 1024;

export const inlineSourceSchema = v.strictObject({
  path: sourcePathSchema,
  content: v.pipe(
    v.string(),
    v.check(
      (content) =>
        content.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(content),
      "File content must be base64.",
    ),
  ),
});
export type InlineSource = v.InferOutput<typeof inlineSourceSchema>;
export type InlineCompileJob = Pick<
  CompileJob,
  "projectId" | "engine" | "mainFile"
> & {
  inlineSources: InlineSource[];
};

/** Best-effort slot hydration on workspace open. */
export const prewarmJobSchema = v.object({
  projectId: compileIdSchema,
  engine: v.optional(compileEngineSchema),
  /** The main file, so the compiler can bring in its preamble format. Needs `engine`. */
  mainFile: v.optional(v.string()),
  /** The sources to download, as for a compile. */
  sources: compileSourcesSchema,
});
export type PrewarmJob = v.InferOutput<typeof prewarmJobSchema>;

export const savedOutputSchema = v.object({
  path: v.string(),
  key: v.string(),
  sizeBytes: v.pipe(v.number(), v.integer(), v.minValue(0)),
});
export type SavedOutput = v.InferOutput<typeof savedOutputSchema>;

export const compileResultSchema = v.object({
  error: v.optional(v.string()),
  exitCode: v.optional(v.pipe(v.number(), v.integer())),
  /** The log, cut in the middle past 512 KiB; the whole log is a saved output. */
  log: v.string(),
  /** What the compiler read in the whole log, whatever the cut. */
  diagnostics: v.optional(v.array(diagnosticSchema), []),
  omittedDiagnostics: v.optional(omittedDiagnosticsSchema, {}),
  pdf: v.optional(v.string()),
  /** The PDF's SHA-256 in lowercase hex. A malformed one is dropped. */
  pdfSha256: v.fallback(
    v.optional(v.pipe(v.string(), v.regex(/^[0-9a-f]{64}$/))),
    undefined,
  ),
  /** Whether the compiler ran a single-pass preview or full multi-pass convergence. */
  passMode: v.optional(compilePassModeSchema),
  /** True when a fast pass detected changes that need full convergence. */
  needsConvergence: v.optional(v.boolean()),
  /**
   * Every output. The PDF, log and SyncTeX are saved before this result is
   * sent; auxiliary outputs follow moments later.
   */
  files: v.array(savedOutputSchema),
  /**
   * How the compile went, sent here so the PDF need not wait for it. Older
   * compilers sent it in a header; a malformed one is dropped.
   */
  timing: v.fallback(v.optional(engineTimingSchema), undefined),
});
export type CompileResult = v.InferOutput<typeof compileResultSchema>;

export const compileRejectionSchema = v.object({
  error: v.string(),
  code: v.picklist([
    "invalid",
    "cancelled",
    "saturated",
    "unavailable",
    "internal",
  ]),
});
export type CompileRejection = v.InferOutput<typeof compileRejectionSchema>;

/** Where a compile ran. */
export const compilePlacementSchema = v.object({
  container: v.string(),
  /** `affinity` reused the project's sources; `spare` started from nothing. */
  outcome: v.picklist(["affinity", "spare"]),
  waitMs: v.pipe(v.number(), v.finite(), v.minValue(0)),
});
export type CompilePlacement = v.InferOutput<typeof compilePlacementSchema>;

export function encodeCompileHeaders(options: CompileOptions) {
  return {
    "Content-Type": "application/json",
    [compileHeaders.id]: options.id,
    [compileHeaders.timeoutMs]: String(options.timeoutMs),
    [compileHeaders.priority]: String(options.priority),
  };
}

export function readCompilePlacement(headers: Headers) {
  const raw = headers.get(compileHeaders.placement);
  if (!raw) return null;
  try {
    const parsed = v.safeParse(compilePlacementSchema, JSON.parse(raw));
    return parsed.success ? parsed.output : null;
  } catch {
    return null;
  }
}

export async function readCompileRejection(
  response: Response,
): Promise<CompileRejection | null> {
  const parsed = v.safeParse(
    compileRejectionSchema,
    await response.json().catch(() => null),
  );
  return parsed.success ? parsed.output : null;
}

const discard: ArchiveSink = { write: () => {} };

/**
 * Streams the PDF into `pdf` as the compiler sends it, then returns the result
 * that lists the saved outputs.
 */
export async function readCompileResponse(
  body: ReadableStream<Uint8Array>,
  pdf?: (size: number) => ArchiveSink | Promise<ArchiveSink>,
  inline = false,
): Promise<CompileResult> {
  let first = true;
  let streamed = false;
  let result: CompileResult | undefined;
  await readArchive(body, {
    maxBytes: inline ? maxResponseBytes + maxRawLogBytes : maxResponseBytes,
    open: async ({ name, size }) => {
      const leading = first;
      first = false;
      if (name === "output.pdf") {
        if (!leading) throw new Error("The compiler must send the PDF first");
        if (!size) throw new Error("The compiler returned an empty PDF");
        if (size > maxPdfBytes) throw new Error("The PDF exceeds 20 MiB");
        streamed = true;
        return (await pdf?.(size)) ?? discard;
      }
      if (name === "output.log" && inline) {
        if (size > maxRawLogBytes)
          throw new Error("The compiler log exceeds its limit");
        return discard;
      }
      if (name !== "result.json") return discard;
      if (size > maxResultBytes)
        throw new Error("The compiler result exceeds its limit");
      return collectEntry(size, (bytes) => {
        result = v.parse(
          compileResultSchema,
          JSON.parse(new TextDecoder().decode(bytes)),
        );
      });
    },
  });
  if (!result) throw new Error("The compiler returned no result");
  if (streamed !== (result.pdf !== undefined))
    throw new Error("The compiler result does not match its PDF");
  return result;
}

export {
  collectArchive,
  readArchive,
  writeArchive,
  type ArchiveSink,
} from "#/features/builds/compiler-archive";
