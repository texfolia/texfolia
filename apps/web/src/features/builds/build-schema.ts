import * as v from "valibot";

import {
  diagnosticSchema,
  omittedDiagnosticsSchema,
} from "#/features/compile/diagnostics-schema";
import {
  compilePassModeSchema,
  jobTimingSchema,
} from "#/features/compile/telemetry-schema";
import { artifactPathSchema } from "#/features/projects/path-policy";

export const maxPdfBytes = 20 * 1024 * 1024;
export const jobIdSchema = v.pipe(
  v.string(),
  v.regex(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/),
);
export const buildStatusSchema = v.picklist([
  "queued",
  "running",
  "succeeded",
  "failed",
]);
export type BuildStatus = v.InferOutput<typeof buildStatusSchema>;

// The fields of a compile job that the compiler returns to the web app. The
// compiler stores more fields; it extends these schemas with them.
const jobFields = {
  id: jobIdSchema,
  revision: v.pipe(v.number(), v.integer(), v.minValue(0)),
  sourceRevision: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
  createdAt: v.string(),
  log: v.optional(v.string(), ""),
  // What the compiler read in the whole log. Absent for a build that didn't
  // get that far.
  diagnostics: v.optional(v.array(diagnosticSchema)),
  omittedDiagnostics: v.optional(omittedDiagnosticsSchema),
  passMode: v.optional(compilePassModeSchema),
  needsConvergence: v.optional(v.boolean()),
  convergenceOf: v.optional(jobIdSchema),
  timing: v.optional(jobTimingSchema),
};
export const queuedJobSchema = v.object({
  ...jobFields,
  status: v.literal("queued"),
});
export const runningJobSchema = v.object({
  ...jobFields,
  status: v.literal("running"),
});
export const succeededJobSchema = v.object({
  ...jobFields,
  status: v.literal("succeeded"),
  artifactUrl: v.optional(v.string()),
  objectKey: v.optional(v.string()),
  sizeBytes: v.pipe(
    v.number(),
    v.integer(),
    v.minValue(0),
    v.maxValue(maxPdfBytes),
  ),
});
export const failedJobSchema = v.object({
  ...jobFields,
  status: v.literal("failed"),
  error: v.string(),
});
export const compileJobSchema = v.variant("status", [
  queuedJobSchema,
  runningJobSchema,
  succeededJobSchema,
  failedJobSchema,
]);
export type CompileJob = v.InferOutput<typeof compileJobSchema>;

export const artifactManifestSchema = v.object({
  id: v.string(),
  revision: v.number(),
  digest: v.string(),
  builtAt: v.string(),
  builtBy: v.string(),
  engine: v.string(),
  pdf: v.nullable(artifactPathSchema),
  /** The PDF's SHA-256, so a viewer showing the same bytes keeps them. */
  pdfSha256: v.optional(v.pipe(v.string(), v.regex(/^[0-9a-f]{64}$/))),
  passMode: v.optional(compilePassModeSchema),
  converged: v.optional(v.boolean()),
  files: v.array(
    v.object({
      path: artifactPathSchema,
      key: v.string(),
      sizeBytes: v.number(),
    }),
  ),
});
export type ArtifactManifest = v.InferOutput<typeof artifactManifestSchema>;

const buildStateSchema = v.object({
  id: jobIdSchema,
  revision: v.pipe(v.number(), v.integer(), v.minValue(0)),
  status: buildStatusSchema,
  log: v.optional(v.string()),
  diagnostics: v.optional(v.array(diagnosticSchema)),
  omittedDiagnostics: v.optional(omittedDiagnosticsSchema),
  passMode: v.optional(compilePassModeSchema),
  needsConvergence: v.optional(v.boolean()),
  convergenceOf: v.optional(jobIdSchema),
  error: v.optional(v.string()),
});
// The project build state the compiler publishes on GET and over its event socket.
export const buildSnapshotSchema = v.object({
  revision: v.pipe(v.number(), v.integer(), v.minValue(0)),
  current: v.optional(v.nullable(buildStateSchema), null),
  latestBuild: v.optional(v.nullable(buildStateSchema), null),
  stale: v.optional(v.boolean(), false),
  artifacts: v.optional(v.nullable(artifactManifestSchema), null),
});
export type BuildSnapshot = v.InferOutput<typeof buildSnapshotSchema>;
