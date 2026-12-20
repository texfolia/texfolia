import { desc, eq } from "drizzle-orm";

import { aiThread, aiTurn, project } from "#lib/server/db/schema.ts";

import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals, url }) => {
  const statusFilter = url.searchParams.get("status") || "all";
  const rows = await locals.db
    .select({
      id: aiTurn.id,
      status: aiTurn.status,
      model: aiTurn.model,
      prompt: aiTurn.prompt,
      createdAt: aiTurn.createdAt,
      finishedAt: aiTurn.finishedAt,
      projectId: project.id,
      projectName: project.name,
      threadTitle: aiThread.title,
    })
    .from(aiTurn)
    .innerJoin(aiThread, eq(aiThread.id, aiTurn.threadId))
    .innerJoin(project, eq(project.id, aiThread.projectId))
    .where(eq(aiTurn.userId, locals.user!.id))
    .orderBy(desc(aiTurn.createdAt))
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
      promptText: String(
        (r.prompt as { text?: string } | null)?.text ?? "",
      ).slice(0, 120),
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
