import { command } from "$app/server";
import { error } from "@sveltejs/kit";
import * as v from "valibot";

import { DraftRevisionConflict } from "#lib/server/collaboration.ts";
import { compileProject, CompileRevisionChanged } from "#lib/server/compile.ts";
import { canWrite } from "#lib/server/projects/access.ts";
import { requireProject } from "#lib/server/projects/request.ts";

import { projectWorkspace } from "./workspace.remote.ts";

export const compileSources = command(
  v.object({
    projectId: v.pipe(v.string(), v.uuid()),
    fast: v.boolean(),
    expectedSourceRevision: v.optional(
      v.pipe(v.string(), v.regex(/^[a-f0-9]{64}$/)),
    ),
  }),
  async ({ projectId, fast, expectedSourceRevision }) => {
    const { locals } = await requireProject(projectId, canWrite);
    const result = await compileProject({
      db: locals.db,
      sources: locals.s3,
      bindings: locals.bindings,
      projectId,
      userId: locals.user?.id,
      fast,
      expectedSourceRevision,
    }).catch((cause: unknown) => {
      if (
        cause instanceof CompileRevisionChanged ||
        cause instanceof DraftRevisionConflict
      )
        error(409, cause.message);
      throw cause;
    });
    await projectWorkspace(projectId).refresh();
    return {
      status: result.status,
      error: result.error,
      stale: result.stale ?? false,
      needsConvergence: result.needsConvergence ?? false,
      sourceRevision: result.sourceRevision,
    };
  },
);
