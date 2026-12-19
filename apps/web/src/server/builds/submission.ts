import * as v from "valibot";

import { jobIdSchema } from "~/lib/builds/build-schema";

import {
  type BuildInput,
  buildInputSchema,
} from "../../lib/builds/build-input";
import type { CompileReservation, Plan } from "../../lib/builds/limits";
import { HttpError } from "../../lib/builds/types";
import type {
  editorVersionSchema,
  ProjectCoordinatorCore,
} from "./coordinator";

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
  /** Skips the coordinator's debounce, where one is set (only tests set one). */
  immediate?: boolean;
};

export type RejectedBuild = {
  ok: false;
  status: number;
  error: string;
  log?: string;
  retryAfter?: number;
};

/** What admission returns: a rejection, or the compile time it reserved. */
export type Admission =
  | RejectedBuild
  | { ok: true; reservation?: CompileReservation }
  | null;

export async function submitBuild(
  core: ProjectCoordinatorCore,
  { id, input, digest, plan, editor, ...options }: BuildSubmission,
  admit: () => Promise<Admission>,
): Promise<{ ok: true; revision: number } | RejectedBuild> {
  try {
    // Checked before admission, which reserves compile time.
    if (!v.safeParse(jobIdSchema, id).success)
      return { ok: false, status: 400, error: "Invalid compilation ID" };
    const parsed = v.safeParse(buildInputSchema, input);
    if (!parsed.success)
      return { ok: false, status: 400, error: "Invalid compile request" };
    const admission = await admit();
    if (admission && !admission.ok) return admission;
    const reservation =
      admission?.reservation && options.userId
        ? { ...admission.reservation, userId: options.userId }
        : undefined;
    // The coordinator keeps the reservation for the build, or releases it.
    const { revision } = await core.submit(
      id,
      parsed.output,
      digest,
      plan,
      editor,
      { ...options, reservation },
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
