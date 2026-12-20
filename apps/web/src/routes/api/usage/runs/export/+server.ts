import { error } from "@sveltejs/kit";
import { desc, eq } from "drizzle-orm";

import { aiThread, aiTurn, project } from "#lib/server/db/schema.ts";

import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ locals }) => {
  if (!locals.user) throw error(401, "Unauthorized");

  const rows = await locals.db
    .select({
      id: aiTurn.id,
      createdAt: aiTurn.createdAt,
      finishedAt: aiTurn.finishedAt,
      status: aiTurn.status,
      model: aiTurn.model,
      projectName: project.name,
      threadTitle: aiThread.title,
    })
    .from(aiTurn)
    .innerJoin(aiThread, eq(aiThread.id, aiTurn.threadId))
    .innerJoin(project, eq(project.id, aiThread.projectId))
    .where(eq(aiTurn.userId, locals.user.id))
    .orderBy(desc(aiTurn.createdAt))
    .limit(500);

  const esc = (s: string) => `"${s.replaceAll('"', '""')}"`;
  const header = "id,created_at,finished_at,status,model,project,thread";
  const lines = rows.map(
    (r) =>
      `${r.id},${r.createdAt.toISOString()},${r.finishedAt?.toISOString() ?? ""},${r.status},${esc(r.model)},${esc(r.projectName)},${esc(r.threadTitle)}`,
  );

  return new Response([header, ...lines].join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="texfolia-ai-runs.csv"',
    },
  });
};
