import { withEnv } from "cloudflare:workers";

import { createDb, type Db } from "~/db";
import { handleBuildQueue } from "~/lib/builds/project-builds.server";
import { withBuckets } from "~/lib/storage/buckets";
import { env as serverEnv } from "~/server-env";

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

export function createWebWorker(
  render: (
    request: Request,
    nonce: string | undefined,
  ) => Response | Promise<Response>,
) {
  return {
    async fetch(request, env) {
      // API requests skip the nonce and the request copy it needs.
      const nonce = needsCspNonce(request) ? createCspNonce() : undefined;
      const response = (await withEnv(withBuckets(env), () => {
        if (!nonce) return render(request, undefined);
        const headers = new Headers(request.headers);
        // Always replace a client-supplied value before the router reads it.
        headers.set(cspNonceHeader, nonce);
        return render(new Request(request, { headers }), nonce);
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
        () =>
          withDb(env, async (db) => {
            const { deleteExpiredProjects } =
              await import("~/data/projects/trash.server");
            await deleteExpiredProjects({ db, collaboration });
          }),
        () =>
          withDb(env, async (db) => {
            const { collectProjectSources } =
              await import("~/data/projects/project-source.server");
            await collectProjectSources({ db, bucket, collaboration });
          }),
        () =>
          withDb(env, async (db) => {
            const { collectGitObjects } =
              await import("~/data/git/links.server");
            await collectGitObjects({ db, bucket });
          }),
      ];
      const stripeKey = serverEnv.STRIPE_SECRET_KEY;
      const teamPriceId = serverEnv.STRIPE_TEAM_PRICE_ID;
      jobs.push(() =>
        withDb(env, async (db) => {
          const { reconcileStorage } =
            await import("~/data/billing/prepaid.server");
          await reconcileStorage(db);
          if (stripeKey) {
            const [{ reconcileAutoRefills }, { getStripeClient }] =
              await Promise.all([
                import("~/lib/billing/prepaid-payments.server"),
                import("~/lib/billing/stripe"),
              ]);
            await reconcileAutoRefills(db, await getStripeClient(stripeKey));
          }
        }),
      );
      // Repairs Team seat quantities after a seat sync failed or never ran.
      if (stripeKey && teamPriceId)
        jobs.push(() =>
          withDb(env, async (db) => {
            const [{ reconcileTeamSeats }, { getStripeClient }] =
              await Promise.all([
                import("~/lib/billing/seats"),
                import("~/lib/billing/stripe"),
              ]);
            await reconcileTeamSeats({
              db,
              stripe: await getStripeClient(stripeKey),
              teamPriceId,
            });
          }),
        );
      if (serverEnv.CLOUDFLARE_AI_API_TOKEN)
        jobs.push(() =>
          withDb(env, async (db) => {
            const [{ aiConfig, gatewayRequestCost }, { reconcileAiUsage }] =
              await Promise.all([
                import("~/lib/ai/gateway.server"),
                import("~/data/billing/metering"),
              ]);
            const config = aiConfig();
            const { retryAfterSeconds } = await reconcileAiUsage({
              db,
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
}
