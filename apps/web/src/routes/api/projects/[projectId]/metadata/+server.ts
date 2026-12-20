import { error, json } from "@sveltejs/kit";
import { and, desc, eq, isNull } from "drizzle-orm";

import { project, projectJob, projectNode } from "#lib/server/db/schema.ts";
import {
  buildNodePaths,
  canWrite,
  resolveProjectAccess,
} from "#lib/server/projects.ts";

import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ params, locals, cookies }) => {
  const access = await resolveProjectAccess(
    locals.db,
    params.projectId,
    locals.user?.id ?? null,
    cookies.get("texfolia_share"),
  );
  if (!access) throw error(404, "Project not found");

  const [nodes, jobs] = await Promise.all([
    locals.db
      .select()
      .from(projectNode)
      .where(
        and(
          eq(projectNode.projectId, params.projectId),
          isNull(projectNode.deletedAt),
        ),
      ),
    locals.db
      .select({
        id: projectJob.id,
        status: projectJob.status,
        durationMs: projectJob.durationMs,
        log: projectJob.log,
        createdAt: projectJob.createdAt,
      })
      .from(projectJob)
      .where(eq(projectJob.projectId, params.projectId))
      .orderBy(desc(projectJob.createdAt))
      .limit(10),
  ]);

  return json({
    id: access.project.id,
    name: access.project.name,
    role: access.role,
    configEngine: access.project.configEngine ?? "pdflatex",
    configMainFile: access.project.configMainFile ?? "main.tex",
    files: buildNodePaths(nodes).map((n) => ({
      id: n.id,
      parentId: n.parentId,
      name: n.name,
      path: n.path,
      kind: n.kind,
      sizeBytes: n.sizeBytes,
    })),
    builds: jobs.map((j) => ({
      id: j.id,
      status: j.status,
      durationMs: j.durationMs,
      log: j.log,
      createdAt: j.createdAt.toISOString(),
    })),
  });
};

export const PATCH: RequestHandler = async ({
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

  const body = (await request.json().catch(() => null)) as {
    name?: string;
    configEngine?: string;
    configMainFile?: string;
  } | null;
  if (!body) throw error(400, "Invalid body");

  const updates: Record<string, unknown> = { updatedAt: new Date() };
  if (body.name?.trim()) updates.name = body.name.trim();
  if (
    body.configEngine &&
    ["pdflatex", "xelatex", "lualatex"].includes(body.configEngine)
  ) {
    updates.configEngine = body.configEngine;
  }
  if (body.configMainFile?.trim())
    updates.configMainFile = body.configMainFile.trim();

  await locals.db
    .update(project)
    .set(updates)
    .where(eq(project.id, params.projectId));
  return json({ ok: true });
};
