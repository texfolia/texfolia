import handler from "@tanstack/react-start/server-entry";
import { createDb, type Db } from "@texfolia/db";
import { withEnv } from "cloudflare:workers";

import { aiConfig, gatewayRequestCost } from "#/lib/ai/gateway.server";
import { expireOrganizationInvitations } from "#/lib/audit/audit.server";
import { reconcileAiUsage } from "#/lib/billing/metering";
import { reconcileTeamSeats } from "#/lib/billing/seats";
import { getStripeClient } from "#/lib/billing/stripe";
import { handleBuildQueue } from "#/lib/builds/project-builds.server";
import { collectGitObjects } from "#/lib/git/actions";
import { withBuckets } from "#/lib/storage/buckets";

import { collectProjectSources } from "./lib/projects/project-source.server";
import { deleteExpiredProjects } from "./lib/projects/trash.server";
import {
  createCspNonce,
  cspNonceHeader,
  needsCspNonce,
  withSecurityHeaders,
} from "./lib/security-headers";

export { ProjectAgents } from "./lib/ai/agent-room.server";
export {
  CompileUsage,
  ProjectBuilds,
} from "./lib/builds/project-builds.server";
export { ProjectCollaboration } from "./lib/collaboration/room";
export { AccountSettings } from "./lib/settings/account-room";

// Runs a job on its own Postgres connection so concurrent jobs do not contend
// on a single-connection pool. Jobs that do not need Postgres never open one.
async function withDb<T>(env: Env, job: (db: Db) => Promise<T>) {
  const db = createDb(env.HYPERDRIVE.connectionString);
  try {
    return await job(db);
  } finally {
    await db.$client.end();
  }
}

// One failing job does not stop the rest.
async function runScheduled(jobs: (() => Promise<unknown>)[]) {
  const results = await Promise.allSettled(jobs.map((job) => job()));
  const failures = results.flatMap((result) =>
    result.status === "rejected" ? [result.reason] : [],
  );
  if (failures.length)
    throw new AggregateError(failures, "Scheduled maintenance failed");
}

export default {
  async fetch(request, env) {
    // API requests skip the nonce and the request copy it needs.
    const nonce = needsCspNonce(request) ? createCspNonce() : undefined;
    const response = (await withEnv(withBuckets(env), () => {
      if (!nonce) return handler.fetch(request);
      const headers = new Headers(request.headers);
      // Always replace a client-supplied value before the router reads it.
      headers.set(cspNonceHeader, nonce);
      return handler.fetch(new Request(request, { headers }));
    })) as Response;
    return withSecurityHeaders({
      response,
      nonce,
      url: request.url,
      development: import.meta.env.DEV,
    });
  },
  queue: (batch, env) => handleBuildQueue(batch, withBuckets(env)),
  async scheduled(_controller, unwrapped) {
    const env = withBuckets(unwrapped);
    const { SOURCES: bucket, COLLABORATION: collaboration } = env;
    const jobs: (() => Promise<unknown>)[] = [
      () => withDb(env, (db) => deleteExpiredProjects({ db, collaboration })),
      () => withDb(env, (db) => expireOrganizationInvitations(db)),
      () =>
        withDb(env, (db) =>
          collectProjectSources({ db, bucket, collaboration }),
        ),
      () => withDb(env, (db) => collectGitObjects({ db, bucket })),
    ];
    const stripeKey = process.env.STRIPE_SECRET_KEY;
    const teamPriceId = process.env.STRIPE_TEAM_PRICE_ID;
    // Repairs Team seat quantities after a seat sync failed or never ran.
    if (stripeKey && teamPriceId)
      jobs.push(() =>
        withDb(env, (db) =>
          reconcileTeamSeats({
            db,
            stripe: getStripeClient(stripeKey),
            teamPriceId,
          }),
        ),
      );
    if (process.env.CLOUDFLARE_AI_API_TOKEN)
      jobs.push(() =>
        withDb(env, async (db) => {
          const config = aiConfig();
          const { retryAfterSeconds } = await reconcileAiUsage({
            db,
            config,
            requestCost: gatewayRequestCost(config),
          });
          if (retryAfterSeconds !== null)
            await env.BACKGROUND.send(
              { kind: "reconcile-ai-usage" },
              { delaySeconds: retryAfterSeconds + 5 },
            );
        }),
      );
    await runScheduled(jobs);
  },
} satisfies ExportedHandler<Env>;
