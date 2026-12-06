import { jobIdSchema } from "@texfolia/contracts";
import * as v from "valibot";

import { type BuildInput, buildInputSchema } from "./build-input";
import type {
  editorVersionSchema,
  ProjectCoordinatorCore,
} from "./coordinator";
import type { Plan } from "./limits";
import { HttpError } from "./types";

export type BuildSubmission = {
  id: string;
  input: BuildInput;
  digest: string;
  plan: Plan;
  editor?: v.InferOutput<typeof editorVersionSchema>;
  clean: boolean;
  /** Run a single TeX pass reusing cached auxiliary files, then converge in the background if needed. */
  fast?: boolean;
  builtBy: string;
  userId?: string;
  /** Skip the auto-compile debounce floor for explicit user-triggered builds. */
  immediate?: boolean;
};

export type RejectedBuild = {
  ok: false;
  status: number;
  error: string;
  log?: string;
  retryAfter?: number;
};

export async function submitBuild(
  core: ProjectCoordinatorCore,
  { id, input, digest, plan, editor, ...options }: BuildSubmission,
  admit: () => Promise<RejectedBuild | null>,
): Promise<{ ok: true; revision: number } | RejectedBuild> {
  try {
    const denied = await admit();
    if (denied) return denied;
    if (!v.safeParse(jobIdSchema, id).success)
      return { ok: false, status: 400, error: "Invalid compilation ID" };
    const parsed = v.safeParse(buildInputSchema, input);
    if (!parsed.success)
      return { ok: false, status: 400, error: "Invalid compile request" };
    const { revision } = await core.submit(
      id,
      parsed.output,
      digest,
      plan,
      editor,
      options,
    );
    return { ok: true, revision };
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    return {
      ok: false,
      status: error.status,
      error: error.message,
      log: error.log,
      retryAfter: error.retryAfter,
    };
  }
}
