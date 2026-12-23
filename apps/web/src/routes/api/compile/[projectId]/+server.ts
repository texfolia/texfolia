import { error, json } from "@sveltejs/kit";
import { compileEngines } from "@texfolia/latex";
import * as v from "valibot";

import { DraftRevisionConflict } from "#lib/server/collaboration.ts";
import { compileProject, CompileRevisionChanged } from "#lib/server/compile.ts";
import { canWrite, resolveProjectAccess } from "#lib/server/projects/access.ts";

import type { RequestHandler } from "./$types";

const compileBodySchema = v.object({
  engine: v.optional(v.picklist(compileEngines)),
  mainFile: v.optional(v.pipe(v.string(), v.trim(), v.minLength(1))),
  clean: v.optional(v.boolean()),
  fast: v.optional(v.boolean()),
  expectedSourceRevision: v.optional(
    v.pipe(v.string(), v.regex(/^[a-f0-9]{64}$/)),
  ),
});

export const POST: RequestHandler = async ({
  params,
  request,
  locals,
  cookies,
}) => {
  const access = await resolveProjectAccess(
    locals.db,
    params.projectId,
    locals.user?.id ?? null,
    cookies.get("texfolia_share"),
  );
  if (!access || !canWrite(access.role)) {
    throw error(403, "Write access required");
  }

  const rawBody = await request.json().catch(() => ({}));
  const parsed = v.safeParse(compileBodySchema, rawBody);
  if (!parsed.success) {
    throw error(400, parsed.issues[0]?.message ?? "Invalid compile options");
  }

  const result = await compileProject({
    db: locals.db,
    sources: locals.s3,
    bindings: locals.bindings,
    projectId: params.projectId,
    userId: locals.user?.id,
    engine: parsed.output.engine,
    mainFile: parsed.output.mainFile,
    clean: parsed.output.clean,
    fast: parsed.output.fast,
    expectedSourceRevision: parsed.output.expectedSourceRevision,
  }).catch((cause) => {
    if (
      cause instanceof CompileRevisionChanged ||
      cause instanceof DraftRevisionConflict
    )
      throw error(409, cause.message);
    throw cause;
  });

  return json(result, { headers: { "Cache-Control": "no-store" } });
};
