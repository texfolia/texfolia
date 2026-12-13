import { withEnv } from "cloudflare:workers";

import { createDb, type Db } from "#/db";
import { handleBuildQueue } from "#/lib/builds/project-builds.server";
import { withBuckets } from "#/lib/storage/buckets";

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
              await import("./lib/projects/trash.server");
            await deleteExpiredProjects({ db, collaboration });
          }),
        () =>
          withDb(env, async (db) => {
            const { expireOrganizationInvitations } =
              await import("#/lib/audit/audit.server");
            await expireOrganizationInvitations(db);
          }),
        () =>
          withDb(env, async (db) => {
            const { collectProjectSources } =
              await import("./lib/projects/project-source.server");
            await collectProjectSources({ db, bucket, collaboration });
          }),
        () =>
          withDb(env, async (db) => {
            const { collectDiscardedTemplates } =
              await import("#/lib/templates/hosted.server");
            await collectDiscardedTemplates(db, bucket);
          }),
        () =>
          withDb(env, async (db) => {
            const { collectGitObjects } = await import("#/lib/git/actions");
            await collectGitObjects({ db, bucket });
          }),
        () =>
          withDb(env, async (db) => {
            const { deleteOldAiUsage } = await import("#/lib/billing/metering");
            await deleteOldAiUsage(db);
          }),
      ];
      const stripeKey = process.env.STRIPE_SECRET_KEY;
      const teamPriceId = process.env.STRIPE_TEAM_PRICE_ID;
      if (process.env.PREPAID_USAGE_PRICING)
        jobs.push(() =>
          withDb(env, async (db) => {
            const { prepaidPricing } =
              await import("#/lib/billing/prepaid-pricing");
            const pricing = prepaidPricing();
            if (!pricing) return;
            const { reconcileStorage } =
              await import("#/lib/billing/prepaid.server");
            await reconcileStorage(db, pricing);
            if (stripeKey) {
              const [{ reconcileAutoRefills }, { getStripeClient }] =
                await Promise.all([
                  import("#/lib/billing/prepaid-payments.server"),
                  import("#/lib/billing/stripe"),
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
                import("#/lib/billing/seats"),
                import("#/lib/billing/stripe"),
              ]);
            await reconcileTeamSeats({
              db,
              stripe: await getStripeClient(stripeKey),
              teamPriceId,
            });
          }),
        );
      if (process.env.CLOUDFLARE_AI_API_TOKEN)
        jobs.push(() =>
          withDb(env, async (db) => {
            const [{ aiConfig, gatewayRequestCost }, { reconcileAiUsage }] =
              await Promise.all([
                import("#/lib/ai/gateway.server"),
                import("#/lib/billing/metering"),
              ]);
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
}
