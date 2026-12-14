import * as v from "valibot";

import {
  compileSourcesSchema,
  type InlineCompileJob,
} from "~/features/builds/compiler-protocol";
import { compileEngineSchema } from "~/features/compile/engines";
import { sourcePathSchema } from "~/features/projects/path-policy";
import { hashSource } from "~/lib/storage";

// What a build compiles: the project as it is saved.
export const buildInputSchema = v.object({
  engine: compileEngineSchema,
  mainFile: v.pipe(sourcePathSchema, v.endsWith(".tex")),
  /** The saved sources' version when the build was asked for. */
  version: v.optional(v.pipe(v.string(), v.maxLength(128)), ""),
  /** The saved sources that version names, which the compiler downloads. */
  sources: compileSourcesSchema,
});
export type BuildInput = v.InferOutput<typeof buildInputSchema>;
export type InlineBuildInput = Omit<InlineCompileJob, "projectId">;

/** Two builds with one digest compile the same thing. */
export const buildDigest = (input: BuildInput) =>
  hashSource(
    new TextEncoder().encode(
      JSON.stringify([input.engine, input.mainFile, input.version]),
    ),
  );
