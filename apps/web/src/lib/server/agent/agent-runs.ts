import { chatParamsFromRequest, RUN_CANCEL_REASON } from "@tanstack/ai";
import { createCloudflareText } from "@tanstack/ai-cloudflare";
import { DurableObject, env } from "cloudflare:workers";

import { admitRun, AgentRefused } from "#lib/server/agent/admission.ts";
import { agentCatalog } from "#lib/server/agent/catalog.ts";
import { runLog } from "#lib/server/agent/durability.ts";
import {
  abandonRun,
  openJournal,
  recoverRun,
  type RunJournal,
  streamRun,
} from "#lib/server/agent/run.ts";
import type { AgentIdentity } from "#lib/server/agent/runs.ts";
import { createAuth } from "#lib/server/auth.ts";
import { getStripeClient } from "#lib/server/billing/stripe-client.ts";
import { connectDb, type Db, withDb } from "#lib/server/db/index.ts";
import { resolveProjectAccess } from "#lib/server/projects/access.ts";
import { createS3Client } from "#lib/server/storage.ts";

const JOURNAL = "journal";
/** Keeps the object in memory while it waits on a model, and finds lost runs. */
const HEARTBEAT_MS = 30_000;

type ActiveRun = AgentIdentity & {
  runId: string;
  abortController: AbortController;
  settling: boolean;
  finished: Promise<void>;
};

/**
 * Runs the agent of one chat. The object, not the request that started it, owns
 * the run, so closing the tab only stops someone watching.
 */
export class AgentRuns extends DurableObject<Cloudflare.Env> {
  #active: ActiveRun | null = null;

  /** Starts a run for a person the web Worker has authenticated. */
  async start(request: Request, identity: AgentIdentity): Promise<Response> {
    const previous = this.#active;
    if (previous && !previous.settling)
      return refusal(409, "A run is already in progress for this chat");

    const finished = Promise.withResolvers<void>();
    const active: ActiveRun = {
      ...identity,
      runId: "",
      abortController: new AbortController(),
      settling: false,
      finished: finished.promise,
    };
    this.#active = active;
    let db: Db | undefined;
    const release = async () => {
      if (this.#active === active) this.#active = null;
      finished.resolve();
      await db?.$client.end();
    };

    try {
      await previous?.finished;
      await this.#recover();
      const params = await chatParamsFromRequest(request);
      active.runId = params.runId;
      const catalog = await agentCatalog().catch((cause) => {
        console.error("Workers AI catalog unavailable", cause);
        throw new AgentRefused(503, "The model catalog is unavailable");
      });
      db = await connectDb();
      const run = await admitRun(db, { ...identity, params }, catalog);
      const journal = openJournal(run);
      const saveJournal = () => this.ctx.storage.put(JOURNAL, journal);
      await saveJournal();
      await this.ctx.storage.setAlarm(Date.now() + HEARTBEAT_MS);

      const { response, finished: over } = streamRun({
        run,
        services: {
          db,
          auth: createAuth(db),
          s3: createS3Client(),
        },
        adapter: modelAdapter(run.model.id),
        log: runLog(request, this.env.DURABLE_STREAMS, run.threadId),
        journal,
        saveJournal,
        abortController: active.abortController,
        onSettling: () => {
          active.settling = true;
        },
        stripeClient: getStripeClient(),
      });
      this.ctx.waitUntil(
        over
          .then(() => this.ctx.storage.deleteAll())
          .catch((cause) => {
            // The heartbeat finds the journal and settles the run.
            console.error("Agent run did not settle", run.runId, cause);
          })
          .finally(release),
      );
      return response;
    } catch (cause) {
      await release();
      if (cause instanceof Response) return cause;
      if (cause instanceof AgentRefused)
        return refusal(cause.status, cause.message);
      throw cause;
    }
  }

  /** Stops a run at the request of the person who started it. */
  async cancel(runId: string) {
    const active = this.#active;
    if (!active) return withDb((db) => abandonRun(db, runId));
    if (active.runId !== runId) return;
    active.abortController.abort(RUN_CANCEL_REASON);
    await active.finished;
  }

  /** Stops the run when its owner can no longer open the project. */
  async accessChanged() {
    const active = this.#active;
    if (!active) return;
    const access = await withDb((db) =>
      resolveProjectAccess(db, active.projectId, active.userId),
    );
    if (!access) active.abortController.abort("Project access was revoked");
  }

  override async alarm() {
    if (!this.#active) {
      try {
        await this.#recover();
      } catch (cause) {
        console.error("Agent run was not recovered", cause);
      }
    }
    if (await this.ctx.storage.get(JOURNAL))
      await this.ctx.storage.setAlarm(Date.now() + HEARTBEAT_MS);
  }

  /** Ends the run that an earlier instance of this object was in the middle of. */
  async #recover() {
    const journal = await this.ctx.storage.get<RunJournal>(JOURNAL);
    if (!journal) return;
    const { runId, threadId } = journal;
    await withDb((db) =>
      recoverRun(
        db,
        journal,
        runLog({ runId }, this.env.DURABLE_STREAMS, threadId, {
          producerEpoch: 1,
        }),
        getStripeClient(),
      ),
    );
    await this.ctx.storage.deleteAll();
  }
}

function refusal(status: number, message: string) {
  return Response.json({ message }, { status });
}

/** Deployed Workers have an AI binding. Local ones use the account's API. */
function modelAdapter(model: string) {
  const { AI, CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_AI_API_TOKEN } =
    env as RuntimeEnv;
  if (AI)
    return createCloudflareText(model, {
      // TanStack AI uses the package types while Vite supplies the global ones.
      binding: AI as Ai & import("@cloudflare/workers-types").Ai,
    });
  if (!CLOUDFLARE_ACCOUNT_ID || !CLOUDFLARE_AI_API_TOKEN)
    throw new AgentRefused(503, "Workers AI is unavailable");
  return createCloudflareText(model, {
    accountId: CLOUDFLARE_ACCOUNT_ID,
    apiKey: CLOUDFLARE_AI_API_TOKEN,
    // A retried request could be billed twice.
    maxRetries: 0,
  });
}
