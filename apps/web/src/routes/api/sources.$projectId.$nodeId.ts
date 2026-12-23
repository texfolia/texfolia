import { GetObjectCommand, NoSuchKey } from "@aws-sdk/client-s3";
import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { and, eq, isNull } from "drizzle-orm";

import { RequestError } from "#lib/request-error.ts";
import { readDocument, storedRevision } from "#lib/server/collaboration.ts";
import { projectNode } from "#lib/server/db/schema.ts";
import { requireProject } from "#lib/server/projects/request.ts";

export const Route = createFileRoute("/api/sources/$projectId/$nodeId")({
  server: {
    handlers: {
      /** A file as collaborators see it now. */
      GET: async ({ context, params: { projectId, nodeId }, request }) => {
        await requireProject(context, projectId);
        const [node] = await context.db
          .select()
          .from(projectNode)
          .where(
            and(
              eq(projectNode.id, nodeId),
              eq(projectNode.projectId, projectId),
              isNull(projectNode.deletedAt),
            ),
          )
          .limit(1);
        if (!node || node.kind === "folder")
          throw new RequestError(404, "File not found");

        const respond = (
          revision: string,
          type: string,
          body: ReadableStream | string | null,
        ) => {
          const headers = {
            "Content-Type": type,
            "Cache-Control": "private, no-cache",
            ETag: `"${revision}"`,
            // Project files are untrusted and share this origin.
            "Content-Security-Policy": "sandbox",
          };
          return request.headers.get("If-None-Match") === headers.ETag
            ? new Response(null, { status: 304, headers })
            : new Response(body, { headers });
        };

        if (node.kind === "text") {
          const { text, revision } = await readDocument(
            context.db,
            context.s3,
            projectId,
            node,
          );
          return respond(revision, "text/plain; charset=utf-8", text);
        }
        const revision = storedRevision(node);
        if (!node.objectKey)
          return respond(revision, "application/octet-stream", null);
        const object = await context.s3
          .send(
            new GetObjectCommand({
              Bucket: env.SOURCES_BUCKET,
              Key: node.objectKey,
            }),
          )
          .catch((cause: unknown) => {
            if (cause instanceof NoSuchKey)
              throw new RequestError(
                500,
                `The stored content of ${node.name} is missing.`,
              );
            throw cause;
          });
        return respond(
          revision,
          object.ContentType ?? "application/octet-stream",
          object.Body!.transformToWebStream(),
        );
      },
    },
  },
});
