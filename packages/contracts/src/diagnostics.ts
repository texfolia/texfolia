import * as v from "valibot";

export const diagnosticSeveritySchema = v.picklist([
  "error",
  "warning",
  "info",
]);
export type DiagnosticSeverity = v.InferOutput<typeof diagnosticSeveritySchema>;

export const diagnosticKindSchema = v.picklist([
  "error",
  "warning",
  "bad-box",
  "missing-file",
  "missing-package",
  "missing-font",
  "missing-character",
  "undefined-reference",
  "undefined-citation",
]);
export type DiagnosticKind = v.InferOutput<typeof diagnosticKindSchema>;

const lineNumber = v.pipe(v.number(), v.integer(), v.minValue(1));

/**
 * One message from a build's TeX, BibTeX or Biber output, read by the compiler
 * from the whole log (apps/compiler/internal/latexlog).
 */
export const diagnosticSchema = v.object({
  severity: diagnosticSeveritySchema,
  kind: diagnosticKindSchema,
  /** The program whose message it is. */
  source: v.picklist(["tex", "bibtex", "biber"]),
  /** The message on one line, with continuation lines joined. */
  message: v.string(),
  /**
   * The project file the message is about. Absent when the log doesn't say, or
   * the file isn't the project's, such as an installed package.
   */
  path: v.optional(v.string()),
  /** 1-based line in `path`. */
  line: v.optional(lineNumber),
  /** The last line of a range, such as a bad box's paragraph. */
  endLine: v.optional(lineNumber),
  /** The package or class that reported the message. */
  package: v.optional(v.string()),
  /** For missing files, packages and fonts: the name TeX looked for. */
  missing: v.optional(v.string()),
  /** For TeX errors: the source text up to where TeX stopped reading. */
  context: v.optional(v.string()),
  /** A plain-language explanation of common messages. */
  hint: v.optional(v.string()),
});
export type Diagnostic = v.InferOutput<typeof diagnosticSchema>;

/**
 * How many diagnostics of each kind the compiler left out of a build's
 * diagnostics, which it limits to the errors first and then the earliest
 * warnings.
 */
export const omittedDiagnosticsSchema = v.record(
  v.string(),
  v.pipe(v.number(), v.integer(), v.minValue(1)),
);
export type OmittedDiagnostics = v.InferOutput<typeof omittedDiagnosticsSchema>;
