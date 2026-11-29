import {
  compileEngineSchema,
  defaultCompileEngine,
  sourcePathSchema,
} from "@texfolia/contracts";
import * as v from "valibot";

import { hashSource } from "#/lib/storage";

// What a build compiles: the project as it is saved. The compiler reads the
// sources itself.
export const buildInputSchema = v.object({
  // Builds saved before engines existed ran Tectonic, closest to pdfLaTeX.
  engine: v.optional(compileEngineSchema, defaultCompileEngine),
  mainFile: v.pipe(sourcePathSchema, v.endsWith(".tex")),
  /** The saved sources' version when the build was asked for. */
  version: v.optional(v.pipe(v.string(), v.maxLength(128)), ""),
});
export type BuildInput = v.InferOutput<typeof buildInputSchema>;

/** Two builds with one digest compile the same thing. */
export const buildDigest = (input: BuildInput) =>
  hashSource(
    new TextEncoder().encode(
      JSON.stringify([input.engine, input.mainFile, input.version]),
    ),
  );
