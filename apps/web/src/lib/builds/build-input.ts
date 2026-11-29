import {
  compileEngineSchema,
  defaultCompileEngine,
  sourcePathSchema,
} from "@texfolia/contracts";
import { z } from "zod";

import { hashSource } from "#/lib/storage";

// What a build compiles: the project as it is saved. The compiler reads the
// sources itself.
export const buildInputSchema = z.object({
  // Builds saved before engines existed ran Tectonic, closest to pdfLaTeX.
  engine: compileEngineSchema.default(defaultCompileEngine),
  mainFile: sourcePathSchema.refine((value) => value.endsWith(".tex")),
  /** The saved sources' version when the build was asked for. */
  version: z.string().max(128).default(""),
});
export type BuildInput = z.infer<typeof buildInputSchema>;

/** Two builds with one digest compile the same thing. */
export const buildDigest = (input: BuildInput) =>
  hashSource(
    new TextEncoder().encode(
      JSON.stringify([input.engine, input.mainFile, input.version]),
    ),
  );
