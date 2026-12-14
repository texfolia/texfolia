import { DurableObject } from "cloudflare:workers";
import * as v from "valibot";

import { buildDigest, buildInputSchema } from "#/features/builds/build-input";
import { handleBuildQueue } from "#/features/builds/project-builds.server";
import type { ProjectEventDelivery } from "#/features/collaboration/protocol";

export {
  CompileUsage,
  ProjectBuilds,
} from "#/features/builds/project-builds.server";

/**
 * Stands in for the project's collaboration room: it passes the builds'
 * events to every socket, as the room does for tabs that may read them.
 */
export class EventsRoom extends DurableObject {
  publishEvents(events: ProjectEventDelivery[]) {
    for (const ws of this.ctx.getWebSockets())
      for (const { frame } of events) ws.send(frame);
  }

  override fetch() {
    const [client, server] = Object.values(new WebSocketPair());
    if (!client || !server) throw new Error("No socket pair");
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }
}

export default {
  queue: handleBuildQueue,
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url);
    const [, , projectId = "", resource, name = "", suffix] =
      url.pathname.split("/");
    const builds = env.BUILDS.getByName(projectId);
    if (!resource) return Response.json(await builds.snapshot(projectId));
    if (resource === "events")
      return env.COLLABORATION.getByName(projectId).fetch(request);
    if (suffix === "pdf") return builds.fetch(request);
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
