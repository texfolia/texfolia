import {
  compileEngineSchema,
  defaultCompileEngine,
  sourcePathSchema,
} from "@texfolia/contracts";
import {
  compileSourceSchema,
  maxCompileSources,
} from "@texfolia/contracts/compiler";
import * as v from "valibot";

import { hashSource } from "#/lib/storage";

// What a build compiles: the project as it is saved.
export const buildInputSchema = v.object({
  // Builds saved before engines existed ran Tectonic, closest to pdfLaTeX.
  engine: v.optional(compileEngineSchema, defaultCompileEngine),
  mainFile: v.pipe(sourcePathSchema, v.endsWith(".tex")),
  /** The saved sources' version when the build was asked for. */
  version: v.optional(v.pipe(v.string(), v.maxLength(128)), ""),
  /**
   * The saved sources that version names, so the compiler need not read the
   * project again. Without them, as for builds saved before this or projects
   * over the file limit, it reads Postgres.
   */
  sources: v.optional(
    v.pipe(v.array(compileSourceSchema), v.maxLength(maxCompileSources)),
  ),
});
export type BuildInput = v.InferOutput<typeof buildInputSchema>;

/** Two builds with one digest compile the same thing. */
export const buildDigest = (input: BuildInput) =>
  hashSource(
    new TextEncoder().encode(
      JSON.stringify([input.engine, input.mainFile, input.version]),
    ),
  );
