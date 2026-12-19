import type * as v from "valibot";

import { hashSource } from "~/lib/source-files";

import type { editorVersionSchema } from "../../server/builds/coordinator";
import type { RejectedBuild } from "../../server/builds/submission";
import type { SavedSource } from "./source-tree";

/**
 * A request to build the saved project. Every compile comes through
 * `ProjectBuilds.compile` with one: the collaboration room's for the editor,
 * and `submitCompile` for the agent and MCP.
 */
export type CompileRequest = {
  /** The caller's ID for this build. A retry with the same ID submits once. */
  id: string;
  userId: string;
  builtBy: string;
  mainFile: string;
  clean?: boolean;
  /** One TeX pass, converging in the background if needed. */
  fast?: boolean;
  /** Started by the editor going idle, not by the user. */
  auto?: boolean;
  editor?: v.InferOutput<typeof editorVersionSchema>;
  /**
   * The caller's `projectMetadataVersion` of the tree with live text: its
   * shape and uploads. Builds read the tree again when theirs differs.
   */
  structure?: string;
  /** Text files the caller just saved. */
  saved?: SavedSource[];
  /** Saved versions the caller knows of other text files. */
  known?: SavedSource[];
};

export type CompileResult =
  | {
      ok: true;
      /** Absent when an earlier request with this ID submitted the build. */
      revision?: number;
    }
  | RejectedBuild;

/** Two requests with one digest ask for the same build. */
export function compileRequestDigest(
  projectId: string,
  request: CompileRequest,
) {
  const clean = Boolean(request.clean);
  return hashSource(
    new TextEncoder().encode(
      JSON.stringify({
        projectId,
        userId: request.userId,
        clean,
        fast: Boolean(request.fast) && !clean,
        metadata: request.structure ?? "",
        editorId: request.editor?.editorId ?? null,
        editorSequence: request.editor?.sequence ?? null,
        mainFile: request.mainFile,
      }),
    ),
  );
}
