import { createFileRoute } from "@tanstack/react-router";

import { archiveName, exportProject } from "#lib/server/projects/archive.ts";
import { requireProject } from "#lib/server/projects/request.ts";

export const Route = createFileRoute("/api/export/$projectId")({
  server: {
    handlers: {
      /** A project's files and folders as a ZIP archive. */
      GET: async ({ context, params: { projectId } }) => {
        const { project } = await requireProject(context, projectId);
        const name = archiveName(project.name);
        return new Response(
          await exportProject(context.db, context.s3, projectId),
          {
            headers: {
              "Content-Type": "application/zip",
              "Content-Disposition": `attachment; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (mark) => `%${mark.charCodeAt(0).toString(16)}`)}`,
              "Cache-Control": "private, no-store",
            },
          },
        );
      },
    },
  },
});
