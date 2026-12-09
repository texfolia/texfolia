import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import * as v from "valibot";

import { requestPrincipal } from "#/lib/auth/request-principal.server";
import { projectSourceKey } from "#/lib/projects/project-source.server";

const uuid = v.pipe(v.string(), v.uuid());

// Storage keys are immutable, so a key names its bytes exactly. Access is
// still checked on every request: `private` keeps shared caches out.
const immutable = "private, max-age=31536000, immutable";
const revalidate = "private, no-cache";

function matches(ifNoneMatch: string | null, etag: string) {
  return (
    !!ifNoneMatch &&
    (ifNoneMatch.trim() === "*" ||
      ifNoneMatch
        .split(",")
        .some((tag) => tag.trim().replace(/^W\//, "") === etag))
  );
}

export const Route = createFileRoute("/api/sources/$projectId/$nodeId")({
  server: {
    handlers: {
      GET: async ({ request, context, params }) => {
        const principal = await requestPrincipal({
          request,
          auth: context.auth,
          db: context.db,
          projectId: params.projectId,
        });
        if (!principal) return new Response("Unauthorized", { status: 401 });
        if (
          !v.safeParse(uuid, params.projectId).success ||
          !v.safeParse(uuid, params.nodeId).success
        )
          return new Response("File not found", { status: 404 });
        let objectKey;
        try {
          objectKey = await projectSourceKey({
            db: context.db,
            userId: principal.userId,
            ...params,
          });
        } catch (error) {
          if (
            error instanceof Error &&
            ["File not found", "Project not found"].includes(error.message)
          )
            return new Response("File not found", { status: 404 });
          throw error;
        }
        const headers: Record<string, string> = {
          "Content-Type": "application/octet-stream",
          "X-Content-Type-Options": "nosniff",
        };
        // An empty file has no key to version it by.
        if (!objectKey)
          return new Response(new Uint8Array(), {
            headers: { ...headers, "Cache-Control": "no-store" },
          });
        const etag = `"${objectKey}"`;
        headers.ETag = etag;
        // `?v=` pins the URL to one version; without a match it must revalidate.
        headers["Cache-Control"] =
          new URL(request.url).searchParams.get("v") === objectKey
            ? immutable
            : revalidate;
        if (matches(request.headers.get("If-None-Match"), etag))
          return new Response(null, { status: 304, headers });
        const object = await env.SOURCES.get(objectKey);
        if (!object) throw new Error("Saved source is missing from storage");
        headers["Content-Length"] = String(object.size);
        return new Response(object.body, { headers });
      },
    },
  },
});
