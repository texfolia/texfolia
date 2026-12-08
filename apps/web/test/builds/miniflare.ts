import { convertV4MiniflareOptions } from "miniflare";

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
  async submit(projectId, submission) {
    const response = await this.env.HANDLER.fetch("http://fixture/projects/" + projectId + "/compile", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Compilation-Id": submission.id },
      body: JSON.stringify(submission.input),
    });
    const body = await response.json();
    return response.ok
      ? { ok: true, revision: body.revision }
      : { ok: false, status: response.status, error: body.error, log: body.log };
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
    serviceBindings: { HANDLER: handler },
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
