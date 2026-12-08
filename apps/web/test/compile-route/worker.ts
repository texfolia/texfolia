import { createDb } from "@texfolia/db";
import * as v from "valibot";

import { projectTools } from "#/lib/ai/tools.server";
import type { BuildSubmission } from "#/lib/builds/submission";

import { createAuth } from "../../src/lib/auth/auth";
import {
  CompileUsage,
  handleBuildQueue,
  ProjectBuilds as Builds,
} from "../../src/lib/builds/project-builds.server";
import { Route } from "../../src/routes/api/compile/$projectId";
import { Route as SourceRoute } from "../../src/routes/api/sources/$projectId/$nodeId";

type TestEnv = Env & { SUBMISSIONS: Fetcher };

export { CompileUsage };

// The real coordinator, reporting each submission and output read to the test.
export class ProjectBuilds extends Builds {
  override async file(projectId: string, path: string) {
    await (this.env as TestEnv).SUBMISSIONS.fetch("http://submissions/read");
    return super.file(projectId, path);
  }

  override async artifact(projectId: string, id: string) {
    await (this.env as TestEnv).SUBMISSIONS.fetch("http://submissions/read");
    return super.artifact(projectId, id);
  }

  override async submit(projectId: string, submission: BuildSubmission) {
    const { SUBMISSIONS } = this.env as TestEnv;
    await SUBMISSIONS.fetch("http://submissions/before");
    const result = await super.submit(projectId, submission);
    const reported = await SUBMISSIONS.fetch("http://submissions/after", {
      method: "POST",
      body: JSON.stringify({
        id: submission.id,
        body: submission.input,
        status: result.ok ? 202 : result.status,
      }),
    });
    if (!reported.ok) throw new Error("Lost coordinator acceptance response");
    return result;
  }
}

export default {
  queue: handleBuildQueue,
  async fetch(request: Request, env: Env) {
    const { pathname } = new URL(request.url);
    const projectId = pathname.split("/").at(-1) ?? "";
    const db = createDb(env.HYPERDRIVE.connectionString);
    try {
      if (pathname.startsWith("/api/sources/")) {
        const [, , , sourceProjectId = "", nodeId = ""] = pathname.split("/");
        const handlers = SourceRoute.options.server?.handlers;
        if (!handlers || typeof handlers === "function" || !handlers.GET)
          throw new Error("Missing source handler");
        if (typeof handlers.GET !== "function")
          throw new Error("Missing source handler");
        return await handlers.GET({
          request,
          context: { db, auth: createAuth(db) },
          params: { projectId: sourceProjectId, nodeId },
          pathname: "/api/sources/$projectId/$nodeId",
          next: () => {
            throw new Error("Unexpected route chaining");
          },
        });
      }
      if (new URL(request.url).searchParams.has("wipe")) {
        await env.BUILDS.getByName(projectId).clear(projectId);
        return new Response(null, { status: 204 });
      }
      const auth = createAuth(db);
      if (new URL(request.url).searchParams.has("assistant")) {
        const session = await auth.api.getSession({ headers: request.headers });
        if (!session) return new Response(null, { status: 401 });
        const compile = projectTools({
          db,
          auth,
          env,
          projectId,
          userId: session.user.id,
          canWrite: true,
          headers: request.headers,
          signal: request.signal,
        }).find((tool) => tool.name === "compile");
        if (!compile?.execute) throw new Error("Missing compile tool");
        const input = v.parse(
          v.object({ mainFile: v.string() }),
          await request.json(),
        );
        return Response.json(await compile.execute(input));
      }
      const handlers = Route.options.server?.handlers;
      if (!handlers || typeof handlers === "function")
        throw new Error("Missing compile handlers");
      const handler =
        request.method === "POST"
          ? handlers.POST
          : request.method === "PATCH"
            ? handlers.PATCH
            : handlers.GET;
      if (typeof handler !== "function")
        throw new Error("Missing compile handler");
      return await handler({
        request,
        context: { db, auth },
        params: { projectId },
        pathname: "/api/compile/$projectId",
        next: () => {
          throw new Error("Unexpected route chaining");
        },
      });
    } finally {
      await db.$client.end();
    }
  },
};
