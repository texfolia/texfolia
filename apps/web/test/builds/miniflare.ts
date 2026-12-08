import { defaultCompileEngine } from "@texfolia/contracts";
import { createDb } from "@texfolia/db";
import {
  convertV4MiniflareOptions,
  Request as RuntimeRequest,
  Response as RuntimeResponse,
} from "miniflare";

import {
  type CompileRequest,
  compileRequestDigest,
  type CompileResult,
} from "#/lib/builds/compile-request";
import { reserveProjectJob } from "#/lib/builds/job-persistence.server";
import { readSourceTree } from "#/lib/builds/source-tree";

type Options = Parameters<typeof convertV4MiniflareOptions>[0];
type WorkerOptions = Exclude<Options, { workers: unknown }>;
type Service = NonNullable<WorkerOptions["serviceBindings"]>[string];

const fixtureScript = `
import { DurableObject } from "cloudflare:workers";
export class ProjectBuilds extends DurableObject {
  sockets = new Set();
  metadataVersion = 0;
  metadataEventsVersion() {
    return this.metadataVersion;
  }
  async openState(projectId) {
    return {
      eventsVersion: this.metadataVersion,
      build: await this.snapshot(projectId),
    };
  }
  invalidateAccess(userIds) {
    this.notifyMetadata();
  }
  notifyMetadata() {
    this.metadataVersion++;
    const frame = JSON.stringify({ type: "metadata", version: this.metadataVersion });
    for (const ws of this.sockets) {
      if (ws.readyState === 1) ws.send(frame);
    }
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
  notifyComment(_projectId, threadId) {
    const frame = JSON.stringify({ type: "comment", threadId });
    for (const ws of this.sockets) {
      if (ws.readyState === 1) ws.send(frame);
    }
  }
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (request.method === "POST" && path.endsWith("/metadata-changed")) {
      this.notifyMetadata();
      return new Response(null, { status: 204 });
    }
    if (!path.endsWith("/events")) return this.env.HANDLER.fetch(request);
    // The handler streams one snapshot per line; a viewer gets one per message.
    const { body } = await this.env.HANDLER.fetch(request.url);
    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    this.sockets.add(server);
    server.send(JSON.stringify({ type: "metadata", version: this.metadataVersion }));
    const reader = body.getReader();
    server.addEventListener("message", () => server.send("pong"));
    server.addEventListener("close", () => {
      this.sockets.delete(server);
      void reader.cancel();
    });
    void (async () => {
      const decoder = new TextDecoder();
      let text = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) return;
        text += decoder.decode(value, { stream: true });
        const lines = text.split("\\n");
        text = lines.pop();
        for (const line of lines) server.send(line);
      }
    })().catch(() => {
      this.sockets.delete(server);
      server.close();
    });
    return new Response(null, { status: 101, webSocket: client });
  }
}
export default { fetch: () => new Response(null, { status: 404 }) };
`;

/**
 * Options for a Worker whose `BUILDS` binding answers with `handler`, in place
 * of real build coordinators. Requests keep their `/projects/<id>/...` paths.
 * `/events` answers with one JSON snapshot per line, and viewers get a socket.
 */
export function withBuildsFixture(options: WorkerOptions, handler: Service) {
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
    durableObjects: { BUILDS: "ProjectBuilds" },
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
