import { desc, eq } from "drizzle-orm";

import { aiRun, aiThread, project } from "#lib/server/db/schema.ts";

import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals, url }) => {
  const statusFilter = url.searchParams.get("status") || "all";
  const rows = await locals.db
    .select({
      id: aiRun.id,
      status: aiRun.status,
      model: aiRun.model,
      request: aiRun.request,
      createdAt: aiRun.startedAt,
      finishedAt: aiRun.finishedAt,
      projectId: project.id,
      projectName: project.name,
      threadTitle: aiThread.title,
    })
    .from(aiRun)
    .innerJoin(aiThread, eq(aiThread.id, aiRun.threadId))
    .innerJoin(project, eq(project.id, aiThread.projectId))
    .where(eq(aiRun.userId, locals.user!.id))
    .orderBy(desc(aiRun.startedAt))
    .limit(100);

  const filtered =
    statusFilter === "all"
      ? rows
      : rows.filter((r) => r.status === statusFilter);

  return {
    statusFilter,
    runs: filtered.map((r) => ({
      id: r.id,
      status: r.status,
      model: r.model,
      promptText: (r.request?.prompt ?? "").slice(0, 120),
      projectId: r.projectId,
      projectName: r.projectName,
      threadTitle: r.threadTitle,
      durationMs: r.finishedAt
        ? Math.max(0, r.finishedAt.getTime() - r.createdAt.getTime())
        : null,
      createdAt: r.createdAt.toISOString(),
    })),
  };
};
