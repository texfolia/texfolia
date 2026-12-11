import * as v from "valibot";

export const durationSchema = v.pipe(v.number(), v.finite(), v.minValue(0));
const duration = durationSchema;
const instant = v.pipe(v.string(), v.isoTimestamp());

export const planSchema = v.picklist(["free", "pro", "team", "unknown"]);
export type Plan = v.InferOutput<typeof planSchema>;
// Tectonic ran builds recorded before the TeX Live compiler.
export const engineSchema = v.picklist([
  "pdflatex",
  "xelatex",
  "lualatex",
  "tectonic",
  "unknown",
]);
export const temperatureSchema = v.picklist(["cold", "warm", "unknown"]);
export const archiveStatusSchema = v.picklist([
  "restored",
  "missing",
  "invalid",
  "warm",
  "unavailable",
]);
export const deliverySchema = v.picklist(["direct", "overflow"]);
export const compilePassModeSchema = v.picklist(["fast", "full"]);
export type CompilePassMode = v.InferOutput<typeof compilePassModeSchema>;

// What happened to the preamble format: loaded, dumped before the build, dumped
// after a fast pass, skipped after it failed, or skipped while another slot dumps it.
export const preambleStatusSchema = v.picklist([
  "hit",
  "built",
  "deferred",
  "failed",
  "busy",
]);

// Reported by the TeX host for one engine request.
export const engineTimingSchema = v.object({
  engine: engineSchema,
  temperature: temperatureSchema,
  inputPrepMs: v.nullable(duration),
  compileMs: v.nullable(duration),
  outputMs: v.nullable(duration),
  firstPdfByteMs: v.optional(v.nullable(duration)),
  cacheUsed: v.optional(v.boolean()),
  passMode: v.optional(compilePassModeSchema),
  needsConvergence: v.optional(v.boolean()),
  containerStartMs: v.optional(duration),
  containerBootId: v.optional(v.string()),
  bootMs: v.optional(v.nullable(duration)),
  imageSizeBytes: v.optional(
    v.nullable(v.pipe(v.number(), v.integer(), v.minValue(0))),
  ),
  archiveFetchMs: v.optional(duration),
  archiveUnpackMs: v.optional(duration),
  archiveBytes: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
  archiveStatus: v.optional(archiveStatusSchema),
  logParseMs: v.optional(duration),
  preambleCacheHit: v.optional(v.boolean()),
  preambleBuildMs: v.optional(duration),
  preambleStatus: v.optional(preambleStatusSchema),
  prewarmed: v.optional(v.boolean()),
});
export type EngineTiming = v.InferOutput<typeof engineTimingSchema>;
export const unknownEngineTiming: EngineTiming = {
  engine: "unknown",
  temperature: "unknown",
  inputPrepMs: null,
  compileMs: null,
  outputMs: null,
};

// Recorded by the compiler on each finished job.
export const jobTimingSchema = v.object({
  ...engineTimingSchema.entries,
  plan: planSchema,
  attempt: v.pipe(v.number(), v.integer(), v.gtValue(0)),
  queueWaitMs: v.nullable(duration),
  engineRequestMs: duration,
  publishMs: duration,
  backendMs: duration,

  // Compiler-clock instants (ISO 8601) for the user-facing timeline. The
  // durations above remain the monotonic measurements.
  debounceMs: v.optional(duration),

  delivery: v.optional(deliverySchema),
  startedAt: v.optional(instant),
  firstPdfAt: v.optional(instant),
  engineFinishedAt: v.optional(instant),
  publishedAt: v.optional(instant),
});
export type JobTiming = v.InferOutput<typeof jobTimingSchema>;

// Browser durations are measured with performance.now() from the compile
// action. They are never converted with the browser's wall clock.
export const previewTimingSchema = v.object({
  outcome: v.picklist(["rendered", "preview_failed"]),
  submissionMs: duration,
  pollingMs: duration,
  downloadMs: duration,
  previewMs: duration,
  actionToPdfMs: duration,
  keystrokeToPdfMs: v.nullable(duration),
  firstPdfByteMs: v.optional(v.nullable(duration)),
  // Clock anchors for the Logs timeline: the submission request leaving the
  // browser and the web route's own processing time, echoed from its response.
  requestSentMs: v.optional(duration),
  serverMs: v.optional(duration),
  // Arrival of the terminal build event over SSE.
  notifiedMs: v.optional(duration),
  passMode: v.optional(compilePassModeSchema),
  converged: v.optional(v.boolean()),
});
export type PreviewTiming = v.InferOutput<typeof previewTimingSchema>;
