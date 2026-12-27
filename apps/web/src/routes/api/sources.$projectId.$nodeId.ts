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

        // Proxies that compress a response mark its ETag as weak.
        const known = request.headers.get("If-None-Match")?.replace(/^W\//, "");
        const respond = (
          revision: string,
          content?: { type: string; body: ReadableStream | string | null },
        ) => {
          const headers = {
            "Cache-Control": "private, no-cache",
            ETag: `"${revision}"`,
            // Project files are untrusted and share this origin.
            "Content-Security-Policy": "sandbox",
          };
          return content && known !== headers.ETag
            ? new Response(content.body, {
                headers: { ...headers, "Content-Type": content.type },
              })
            : new Response(null, { status: 304, headers });
        };

        const stored = storedRevision(node);
        if (!node.draft && known === `"${stored}"`) return respond(stored);
        if (node.kind === "text") {
          const { text, revision } = await readDocument(
            context.db,
            context.s3,
            projectId,
            node,
          );
          return respond(revision, {
            type: "text/plain; charset=utf-8",
            body: text,
          });
        }
        if (!node.objectKey)
          return respond(stored, {
            type: "application/octet-stream",
            body: null,
          });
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
        return respond(stored, {
          type: object.ContentType ?? "application/octet-stream",
          body: object.Body!.transformToWebStream(),
        });
      },
    },
  },
});
