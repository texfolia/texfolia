import { createDb } from "@texfolia/db";
import { DurableObject } from "cloudflare:workers";
import * as v from "valibot";

import { projectTools } from "#/lib/ai/tools.server";
import { editorVersionSchema } from "#/lib/builds/coordinator";
import type { BuildSubmission } from "#/lib/builds/submission";
import { publicCompile } from "#/lib/compile/public.server";
import { lockProject } from "#/lib/projects/access";

import { createAuth } from "../../src/lib/auth/auth";
import {
  CompileUsage,
  handleBuildQueue,
  ProjectBuilds as Builds,
} from "../../src/lib/builds/project-builds.server";
import { Route } from "../../src/routes/api/compile.$projectId";
import { Route as SourceRoute } from "../../src/routes/api/sources.$projectId.$nodeId";

type TestEnv = Env & { SUBMISSIONS: Fetcher };

export { CompileUsage };

// Takes the coordinator's events for tabs, which this suite does not open.
export class EventsRoom extends DurableObject {
  publishEvents() {}
}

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
      if (pathname === "/api/v1/compile")
        return await publicCompile(request, db, env);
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
      const forgetPlan = new URL(request.url).searchParams.get("forget-plan");
      if (forgetPlan) {
        // What the billing hooks do after a subscription changes.
        await env.COMPILE_USAGE.getByName(forgetPlan).forgetPlan();
        return new Response(null, { status: 204 });
      }
      if (new URL(request.url).searchParams.has("tree")) {
        // What saving files through the app tells the coordinator.
        await env.BUILDS.getByName(projectId).notifyMetadata(projectId);
        return new Response(null, { status: 204 });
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
          userName: session.user.name,
          agentName: "Texfolia assistant",
          env,
          projectId,
          userId: session.user.id,
          canWrite: true,
          signal: request.signal,
        }).find((tool) => tool.name === "compile");
        if (!compile?.execute) throw new Error("Missing compile tool");
        const input = v.parse(
          v.object({ mainFile: v.string() }),
          await request.json(),
        );
        return Response.json(await compile.execute(input));
      }
      if (request.method === "POST" && request.headers.has("X-Compilation-Id"))
        return await roomCompile(request, env, db, auth, projectId);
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

// Stands in for the collaboration room's compile request, which the editor
// sends on its socket: the HTTP shape keeps these tests close to the wire.
async function roomCompile(
  request: Request,
  env: Env,
  db: ReturnType<typeof createDb>,
  auth: ReturnType<typeof createAuth>,
  projectId: string,
) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session)
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    await lockProject({
      tx: db,
      projectId,
      userId: session.user.id,
      access: "write",
      lock: "none",
    });
  } catch {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }
  const { headers } = request;
  const body = v.parse(
    v.object({ mainFile: v.string() }),
    await request.json(),
  );
  const id = headers.get("X-Compilation-Id") ?? crypto.randomUUID();
  const editorId = headers.get("X-Editor-Id");
  const editor = editorId
    ? v.parse(editorVersionSchema, {
        editorId,
        sequence: Number(headers.get("X-Editor-Sequence")),
      })
    : undefined;
  let result;
  try {
    result = await env.BUILDS.getByName(projectId).compile(projectId, {
      id,
      userId: session.user.id,
      builtBy: session.user.name,
      mainFile: body.mainFile,
      clean: headers.get("X-Clean-Build") === "1",
      fast: headers.get("X-Fast-Preview") === "1",
      auto: headers.get("X-Auto-Compile") === "1",
      editor,
      structure: headers.get("X-Source-Metadata") ?? undefined,
    });
  } catch {
    // As the room answers: the build may still have been accepted.
    result = { ok: true as const, revision: undefined };
  }
  if (!result.ok)
    return Response.json(
      { error: result.error, log: result.log },
      { status: result.status },
    );
  const statusUrl = `/api/compile/${projectId}?job=${id}`;
  return Response.json(
    { id, revision: result.revision, statusUrl },
    { status: 202, headers: { Location: statusUrl } },
  );
}
