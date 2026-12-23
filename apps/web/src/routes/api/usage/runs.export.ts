import { createFileRoute } from "@tanstack/react-router";
import { desc, eq } from "drizzle-orm";

import { aiRun, aiThread, project } from "#lib/server/db/schema.ts";
import { requireUser } from "#lib/server/projects/request.ts";

const quoted = (text: string) => `"${text.replaceAll('"', '""')}"`;

export const Route = createFileRoute("/api/usage/runs/export")({
  server: {
    handlers: {
      GET: async ({ context }) => {
        const { id: userId } = requireUser(context);
        const rows = await context.db
          .select({
            id: aiRun.id,
            createdAt: aiRun.startedAt,
            finishedAt: aiRun.finishedAt,
            status: aiRun.status,
            model: aiRun.model,
            projectName: project.name,
            threadTitle: aiThread.title,
          })
          .from(aiRun)
          .innerJoin(aiThread, eq(aiThread.id, aiRun.threadId))
          .innerJoin(project, eq(project.id, aiThread.projectId))
          .where(eq(aiRun.userId, userId))
          .orderBy(desc(aiRun.startedAt))
          .limit(500);

        const header = "id,created_at,finished_at,status,model,project,thread";
        const lines = rows.map(
          (r) =>
            `${r.id},${r.createdAt.toISOString()},${r.finishedAt?.toISOString() ?? ""},${r.status},${quoted(r.model)},${quoted(r.projectName)},${quoted(r.threadTitle)}`,
        );
        return new Response([header, ...lines].join("\n"), {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition":
              'attachment; filename="texfolia-ai-runs.csv"',
          },
        });
      },
    },
  },
});
