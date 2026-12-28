import { S3ServiceException } from "@aws-sdk/client-s3";
import { createFileRoute } from "@tanstack/react-router";

import { RequestError } from "#lib/request-error.ts";
import { getCompileArtifact } from "#lib/server/compile.ts";
import { requireProject } from "#lib/server/projects/request.ts";

export const Route = createFileRoute("/api/pdf/$projectId/$jobId")({
  server: {
    handlers: {
      GET: async ({ context, params: { projectId, jobId }, request }) => {
        await requireProject(context, projectId);
        const { db, s3 } = context;
        const artifact = await getCompileArtifact(
          db,
          s3,
          projectId,
          jobId,
          "pdf",
          request.headers.get("Range") ?? undefined,
        ).catch((cause: unknown) => {
          if (
            cause instanceof S3ServiceException &&
            cause.name === "InvalidRange"
          )
            throw new RequestError(416, "The PDF ends before this range");
          throw cause;
        });
        if (!artifact) throw new RequestError(404, "Build artifact not found");
        const { Body, ContentLength, ContentRange, ETag } = artifact;
        // Workers send a Content-Length only for a stream of known length.
        const body = Body!
          .transformToWebStream()
          .pipeThrough(new FixedLengthStream(ContentLength!));
        return new Response(body, {
          status: ContentRange ? 206 : 200,
          headers: {
            "Content-Type": "application/pdf",
            "Cache-Control": "private, max-age=31536000, immutable",
            "Accept-Ranges": "bytes",
            ETag: ETag!,
            ...(ContentRange && { "Content-Range": ContentRange }),
          },
        });
      },
    },
  },
});
