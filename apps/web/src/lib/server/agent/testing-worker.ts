import { DurableObject, exports } from "cloudflare:workers";

import { runLog } from "./durability.ts";
import { followLog, say, ScriptedModel, streamThrough } from "./testing.ts";

export { StreamObject } from "@durable-streams/server-cloudflare";

const threadId = "thread";

/** Owns a run as `AgentRuns` does, with a scripted model and no database. */
export class ScriptedRuns extends DurableObject {
  #left = Promise.withResolvers<void>();

  override async fetch(request: Request) {
    if (request.headers.has("Last-Event-ID")) {
      const rest = followLog(runLog(request, threadId));
      this.#left.resolve();
      return new Response(await rest);
    }
    const model = new ScriptedModel([
      say(["Hello", " again"], (piece) =>
        piece ? this.#left.promise : undefined,
      ),
    ]);
    const run = { threadId, runId: "run", model };
    return streamThrough(runLog(run, threadId), run);
  }
}

export default {
  fetch: (request) =>
    (
      exports as unknown as { ScriptedRuns: DurableObjectNamespace }
    ).ScriptedRuns.getByName(threadId).fetch(request),
} satisfies ExportedHandler;
