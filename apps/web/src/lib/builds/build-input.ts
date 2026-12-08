import {
  compileEngineSchema,
  defaultCompileEngine,
  sourcePathSchema,
} from "@texfolia/contracts";
import { compileSourcesSchema } from "@texfolia/contracts/compiler";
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
   * The saved sources that version names, which the compiler downloads. A
   * pending build saved when projects over 200 files listed none has none,
   * and the compiler refuses it.
   */
  sources: v.optional(compileSourcesSchema, []),
});
export type BuildInput = v.InferOutput<typeof buildInputSchema>;

/** Two builds with one digest compile the same thing. */
export const buildDigest = (input: BuildInput) =>
  hashSource(
    new TextEncoder().encode(
      JSON.stringify([input.engine, input.mainFile, input.version]),
    ),
  );
