import {
  convertV4MiniflareOptions,
  Request as RuntimeRequest,
  Response as RuntimeResponse,
} from "miniflare";

import { createDb } from "~/db";
import {
  type CompileRequest,
  compileRequestDigest,
  type CompileResult,
} from "~/features/builds/compile-request";
import { reserveProjectJob } from "~/features/builds/job-persistence.server";
import { readSourceTree } from "~/features/builds/source-tree";
import { defaultCompileEngine } from "~/features/compile/engines";

type Options = Parameters<typeof convertV4MiniflareOptions>[0];
type WorkerOptions = Exclude<Options, { workers: unknown }>;
type Service = NonNullable<WorkerOptions["serviceBindings"]>[string];

const fixtureScript = `
import { DurableObject } from "cloudflare:workers";
// Snapshots go to the project's tabs as build events.
const buildFrame = (line) =>
  line.startsWith('{"type":') ? line : '{"type":"build","snapshot":' + line + "}";
export class ProjectBuilds extends DurableObject {
  metadataVersion = 0;
  following = null;
  latest = null;
  metadataEventsVersion() {
    return this.metadataVersion;
  }
  async openState(projectId) {
    return {
      eventsVersion: this.metadataVersion,
      build: await this.snapshot(projectId),
    };
  }
  // Sends events through the project's room, as ProjectBuilds does.
  publish(projectId, events) {
    const room = this.env.COLLABORATION?.getByName(projectId);
    if (room) this.ctx.waitUntil(room.publishEvents(events));
  }
  // Follows the handler's snapshots, one per line, from the first tab on.
  follow(projectId) {
    if (this.following) return;
    this.following = (async () => {
      const { body } = await this.env.HANDLER.fetch(
        "http://fixture/projects/" + projectId + "/events",
      );
      const reader = body.getReader();
      const decoder = new TextDecoder();
      let text = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) return;
        text += decoder.decode(value, { stream: true });
        const lines = text.split("\\n");
        text = lines.pop();
        for (const line of lines) {
          this.latest = buildFrame(line);
          this.publish(projectId, [{ frame: this.latest }]);
        }
      }
    })().finally(() => {
      this.following = null;
    });
    this.ctx.waitUntil(this.following.catch(() => {}));
  }
  async openingEvents(projectId) {
    this.follow(projectId);
    const metadata = {
      frame: JSON.stringify({ type: "metadata", version: this.metadataVersion }),
    };
    return this.latest ? [{ frame: this.latest }, metadata] : [metadata];
  }
  invalidateAccess() {}
  notifyAccessChanged(projectId, userIds) {
    this.notifyMetadata(projectId, userIds);
  }
  notifyMetadata(projectId, userIds) {
    this.metadataVersion++;
    const frame = JSON.stringify({ type: "metadata", version: this.metadataVersion });
    this.publish(projectId, [{ frame, ...(userIds ? { userIds } : {}) }]);
  }
  async compile(projectId, request) {
    const response = await this.env.HANDLER.fetch("http://fixture/projects/" + projectId + "/compile-request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
    });
    return response.json();
  }
  async snapshot(projectId) {
    return (await this.env.HANDLER.fetch("http://fixture/projects/" + projectId)).json();
  }
  async changed(projectId) {
    await this.env.HANDLER.fetch("http://fixture/projects/" + projectId + "/changed", { method: "POST" });
    return this.snapshot(projectId);
  }
  async clear(projectId) {
    await this.env.HANDLER.fetch("http://fixture/projects/" + projectId + "/build", { method: "DELETE" });
  }
  async get(projectId, id) {
    const response = await this.env.HANDLER.fetch("http://fixture/projects/" + projectId + "/jobs/" + id);
    return response.ok ? response.json() : null;
  }
  async file(projectId, path) {
    const query = new URLSearchParams({ path });
    const response = await this.env.HANDLER.fetch("http://fixture/projects/" + projectId + "/build/files?" + query);
    return response.ok ? response.body : null;
  }
  async artifact(projectId, id) {
    const response = await this.env.HANDLER.fetch("http://fixture/projects/" + projectId + "/compilations/" + id + ".pdf");
    return response.ok ? response.body : null;
  }
  notifyComment(projectId, threadId) {
    const frame = JSON.stringify({ type: "comment", threadId });
    this.publish(projectId, [{ frame, signedIn: true }]);
  }
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (request.method === "POST" && path.endsWith("/metadata-changed")) {
      this.notifyMetadata(path.split("/")[2]);
      return new Response(null, { status: 204 });
    }
    return this.env.HANDLER.fetch(request);
  }
}
export default { fetch: () => new Response(null, { status: 404 }) };
`;

/**
 * Options for a Worker whose `BUILDS` binding answers with `handler`, in place
 * of real build coordinators. Requests keep their `/projects/<id>/...` paths.
 * `/events` answers with one JSON snapshot per line, which reach the project's
 * tabs through the Worker's own collaboration rooms, when it has them.
 */
export function withBuildsFixture(options: WorkerOptions, handler: Service) {
  const room = options.durableObjects?.COLLABORATION;
  const roomClass = typeof room === "string" ? room : room?.className;
  const connectionString = options.hyperdrives?.HYPERDRIVE;
  const handle: Service =
    typeof handler === "function" && typeof connectionString === "string"
      ? async (request, mf) => {
          if (!new URL(request.url).pathname.endsWith("/compile-request"))
            return handler(request, mf);
          return RuntimeResponse.json(
            await compileThroughFixture(connectionString, request, (input) =>
              handler(input, mf),
            ),
          );
        }
      : handler;
  const converted = convertV4MiniflareOptions({
    ...options,
    durableObjects: {
      ...options.durableObjects,
      BUILDS: { className: "ProjectBuilds", scriptName: "builds-fixture" },
    },
  });
  const fixture = convertV4MiniflareOptions({
    name: "builds-fixture",
    modules: true,
    script: fixtureScript,
    compatibilityDate: "2026-10-31",
    durableObjects: {
      BUILDS: "ProjectBuilds",
      ...(roomClass && options.name
        ? {
            COLLABORATION: { className: roomClass, scriptName: options.name },
          }
        : {}),
    },
    serviceBindings: { HANDLER: handle },
  });
  return {
    ...converted,
    workers: [...(converted.workers ?? []), ...(fixture.workers ?? [])],
  };
}

const overflow = {
  maxBatchSize: 1,
  maxBatchTimeout: 0,
  maxRetries: 1,
  deadLetterQueue: "compile-dlq",
};

/** Every binding the real build coordinators use, as `wrangler.jsonc` does. */
export const buildsBindings = {
  durableObjects: {
    BUILDS: { className: "ProjectBuilds", useSQLite: true as const },
    COMPILE_USAGE: { className: "CompileUsage", useSQLite: true as const },
  },
  r2Buckets: ["SOURCES", "BUILD_ARTIFACTS"],
  ratelimits: {
    COMPILE_LIMIT: {
      namespace_id: "244",
      simple: { limit: 2, period: 10 as const },
    },
  },
  queueProducers: {
    COMPILE_PRO: "compile-pro",
    COMPILE_FREE: "compile-free",
    BACKGROUND: "background",
  },
  queueConsumers: {
    "compile-pro": overflow,
    "compile-free": overflow,
    "compile-dlq": { maxBatchSize: 10, maxBatchTimeout: 5 },
    background: { maxBatchSize: 20, maxBatchTimeout: 5 },
  },
} satisfies Partial<WorkerOptions>;

/**
 * Does what `ProjectBuilds.compile` does before it submits, reserving the
 * job's row and reading the saved project, then hands `/compile` the build
 * input, as the fixture's `submit` once did.
 */
async function compileThroughFixture(
  connectionString: string,
  request: RuntimeRequest,
  submit: (input: RuntimeRequest) => RuntimeResponse | Promise<RuntimeResponse>,
): Promise<CompileResult> {
  const projectId = new URL(request.url).pathname.split("/")[2] ?? "";
  const compile = (await request.json()) as CompileRequest;
  const db = createDb(connectionString);
  let input;
  try {
    const kind = await reserveProjectJob(db, {
      id: compile.id,
      projectId,
      requestDigest: await compileRequestDigest(projectId, compile),
      receivedAt: new Date().toISOString(),
    });
    if (kind === "retry") return { ok: true };
    if (kind === "conflict")
      return { ok: false, status: 409, error: "Compilation ID already used" };
    const tree = await readSourceTree(db, projectId);
    if (!tree) return { ok: false, status: 404, error: "Project not found" };
    const { configKey, version, sources } = await tree.snapshot();
    input = {
      engine:
        configKey && tree.engine?.configKey === configKey
          ? tree.engine.engine
          : defaultCompileEngine,
      mainFile: compile.mainFile,
      version,
      sources,
    };
  } finally {
    await db.$client.end();
  }
  const response = await submit(
    new RuntimeRequest(`http://fixture/projects/${projectId}/compile`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Compilation-Id": compile.id,
      },
      body: JSON.stringify(input),
    }),
  );
  const body = (await response.json()) as {
    revision?: number;
    error?: string;
    log?: string;
  };
  return response.ok
    ? { ok: true, revision: body.revision }
    : {
        ok: false,
        status: response.status,
        error: body.error ?? "Compilation failed",
        log: body.log,
      };
}
