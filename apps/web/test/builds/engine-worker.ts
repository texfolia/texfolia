import * as v from "valibot";

import { buildDigest, buildInputSchema } from "#/lib/builds/build-input";
import { handleBuildQueue } from "#/lib/builds/project-builds.server";

export {
  CompileUsage,
  ProjectBuilds,
} from "#/lib/builds/project-builds.server";

export default {
  queue: handleBuildQueue,
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url);
    const [, , projectId = "", resource, name = "", suffix] =
      url.pathname.split("/");
    const builds = env.BUILDS.getByName(projectId);
    if (!resource) return Response.json(await builds.snapshot(projectId));
    if (resource === "events" || suffix === "pdf") return builds.fetch(request);
    if (resource === "compile") {
      const { id, ...body } = await request.json<Record<string, unknown>>();
      if (typeof id !== "string") return new Response(null, { status: 400 });
      const input = v.parse(buildInputSchema, body);
      const result = await builds.submit(projectId, {
        id,
        input,
        digest: await buildDigest(input),
        userId: "engine-test",
        plan: "pro",
        clean: false,
        builtBy: "Engine test",
      });
      return Response.json(result, { status: result.ok ? 202 : result.status });
    }
    if (resource === "jobs")
      return Response.json(await builds.get(projectId, name));
    const body =
      resource === "build"
        ? await builds.file(projectId, url.searchParams.get("path") ?? "")
        : await builds.artifact(projectId, name.replace(/\.pdf$/, ""));
    return body ? new Response(body) : new Response(null, { status: 404 });
  },
};
