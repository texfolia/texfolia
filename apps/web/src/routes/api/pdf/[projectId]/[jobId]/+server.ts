import { error } from "@sveltejs/kit";
import { and, eq } from "drizzle-orm";

import { projectJob } from "#lib/server/db/schema.ts";
import { resolveProjectAccess } from "#lib/server/projects.ts";

import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ params, locals, cookies }) => {
  const access = await resolveProjectAccess(
    locals.db,
    params.projectId,
    locals.user?.id ?? null,
    cookies.get("texfolia_share"),
  );
  if (!access) throw error(404, "Project not found");

  const [job] = await locals.db
    .select()
    .from(projectJob)
    .where(
      and(
        eq(projectJob.id, params.jobId),
        eq(projectJob.projectId, params.projectId),
      ),
    )
    .limit(1);
  if (!job?.objectKey) throw error(404, "PDF not found");

  const obj = await locals.artifacts.get(job.objectKey);
  if (!obj) throw error(404, "PDF artifact missing");

  return new Response(await obj.arrayBuffer(), {
    headers: {
      "Content-Type": "application/pdf",
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
};
