import { createFileRoute } from "@tanstack/react-router";

import { RequestError } from "#lib/request-error.ts";
import { getCompileArtifact } from "#lib/server/compile.ts";
import { requireProject } from "#lib/server/projects/request.ts";

export const Route = createFileRoute("/api/synctex/$projectId/$jobId")({
  server: {
    handlers: {
      GET: async ({ context, params: { projectId, jobId } }) => {
        await requireProject(context, projectId);
        const { db, s3 } = context;
        const artifact = await getCompileArtifact(
          db,
          s3,
          projectId,
          jobId,
          "synctex",
        );
        if (!artifact) throw new RequestError(404, "Build artifact not found");
        return new Response(artifact.Body!.transformToWebStream(), {
          headers: {
            "Content-Type": "application/octet-stream",
            "Cache-Control": "private, max-age=31536000, immutable",
          },
        });
      },
    },
  },
});
