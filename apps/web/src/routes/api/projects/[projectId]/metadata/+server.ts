import { error, json } from "@sveltejs/kit";
import { desc, eq } from "drizzle-orm";

import { projectJob } from "#lib/server/db/schema.ts";
import {
  listProjectNodes,
  listProjectReviews,
  loadProjectConfig,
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

  const [nodes, jobs, threads] = await Promise.all([
    listProjectNodes(locals.db, params.projectId),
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
    listProjectReviews(locals.db, params.projectId),
  ]);

  const config = await loadProjectConfig(
    locals.db,
    locals.sources,
    params.projectId,
    nodes,
  );

  return json(
    {
      id: access.project.id,
      name: access.project.name,
      role: access.role,
      configEngine: config.engine,
      configMainFile: config.mainFile,
      files: nodes.map((n) => ({
        id: n.id,
        parentId: n.parentId,
        name: n.name,
        path: n.path,
        kind: n.kind,
        sizeBytes: n.sizeBytes,
        objectKey: n.objectKey,
      })),
      threads,
      builds: jobs.map((j) => ({
        id: j.id,
        status: j.status,
        durationMs: j.durationMs,
        log: j.log,
        createdAt: j.createdAt.toISOString(),
      })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
};
