import { error, json } from "@sveltejs/kit";

import {
  type CompileEngine,
  compileProject,
  listCompileJobs,
} from "#lib/server/compile.ts";
import { canWrite, resolveProjectAccess } from "#lib/server/projects.ts";

import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ params, locals, cookies }) => {
  const access = await resolveProjectAccess(
    locals.db,
    params.projectId,
    locals.user?.id ?? null,
    cookies.get("texfolia_share"),
  );
  if (!access) throw error(404, "Project not found");

  const jobs = await listCompileJobs(locals.db, params.projectId);
  return json({ jobs });
};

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
  if (!access || !canWrite(access.role))
    throw error(403, "Write access required");

  const body = (await request.json().catch(() => ({}))) as {
    engine?: CompileEngine;
    mainFile?: string;
    clean?: boolean;
    fast?: boolean;
  };

  const engine = (body.engine ??
    access.project.configEngine ??
    "pdflatex") as CompileEngine;
  const mainFile = body.mainFile ?? access.project.configMainFile ?? undefined;

  const result = await compileProject({
    db: locals.db,
    artifacts: locals.artifacts,
    projectId: params.projectId,
    engine,
    mainFile,
    clean: body.clean,
    fast: body.fast,
  });

  return json(result, { headers: { "Cache-Control": "no-store" } });
};
