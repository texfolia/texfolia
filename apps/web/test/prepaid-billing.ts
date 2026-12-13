import { setSystemTime } from "bun:test";
import assert from "node:assert/strict";

import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2";
import { betterAuth } from "better-auth";
import { organization } from "better-auth/plugins";
import { eq } from "drizzle-orm";
import Stripe from "stripe";

import { createDb } from "#/db";
import * as schema from "#/db/schema";
import { aiEntitlement } from "#/features/billing/entitlements";
import {
  getAiSettings,
  reconcileAiUsage,
  reserveAiRequest,
} from "#/features/billing/metering";
import { withPrepaidCompile } from "#/features/billing/prepaid-compile.server";
import {
  prepaidStripeEvent,
  reconcileAutoRefills,
  saveAutoRefill,
  startTopUp,
} from "#/features/billing/prepaid-payments.server";
import {
  aiMarkup,
  plans,
  usagePrices,
} from "#/features/billing/plans";
import {
  aiPrice,
  bytesPerGb,
  msPerHour,
  nanosPerCent,
  overageUnits,
  scaleCost,
  unitRate,
} from "#/features/billing/prepaid-pricing";
import {
  getPrepaidOverview,
  type BillingScope,
  reservePrepaidUsage,
  settlePrepaidUsage,
  trackStorageChange,
} from "#/features/billing/prepaid.server";
import { createBillingPlugin } from "#/features/billing/stripe";
import { BillingError } from "#/features/billing/usage";

import { testDatabase } from "./test-database";

const { db, connectionString } = await testDatabase();
// Expectations follow the real allowances and prices in plans.ts.
const free = plans.free.limits.included;
const freeCompileMs = BigInt(Math.round(free.compileHours * Number(msPerHour)));
const freeAiTokens = BigInt(free.aiTokens);
const compileRate = unitRate(usagePrices.compilePerHourUsd);
const storageRate = unitRate(usagePrices.storagePerGbMonthUsd);
process.env.BETTER_AUTH_URL = "http://localhost:3000";

async function personal(customer?: string): Promise<BillingScope> {
  const referenceId = crypto.randomUUID();
  await db.insert(schema.user).values({
    id: referenceId,
    name: "Billing fixture",
    email: `${referenceId}@example.com`,
    emailVerified: true,
    createdAt: new Date(),
    stripeCustomerId: customer,
  });
  return { referenceId, organization: false };
}

async function balance(scope: BillingScope) {
  const row = await db.query.prepaidAccount.findFirst({
    where: { referenceId: scope.referenceId },
  });
  return row?.balanceNanos ?? 0n;
}

const calls: string[] = [];
const autoIntents = new Map<string, object>();
const stripeServer = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (
      request.method === "GET" &&
      pathname === "/v1/checkout/sessions/cs_fixture"
    )
      return Response.json({
        id: "cs_fixture",
        status: "open",
        url: "https://checkout.stripe.com/test-fixture",
      });
    const params = new URLSearchParams(await request.text());
    if (pathname === "/v1/checkout/sessions") {
      calls.push("checkout");
      assert.equal(params.get("customer"), "cus_fixture");
      assert.equal(
        params.get("payment_intent_data[setup_future_usage]"),
        "off_session",
      );
      return Response.json({
        id: "cs_fixture",
        status: "open",
        url: "https://checkout.stripe.com/test-fixture",
      });
    }
    if (pathname === "/v1/payment_intents") {
      const key = request.headers.get("Idempotency-Key");
      assert(key);
      calls.push(key);
      const existing = autoIntents.get(key);
      if (existing) return Response.json(existing);
      const id = params.get("metadata[texfolia_prepaid_top_up]");
      assert(id);
      autoIntents.set(key, {
        id: `pi_auto_${id}`,
        status: "succeeded",
        amount_received: Number(params.get("amount")),
        currency: "usd",
        customer: params.get("customer"),
        metadata: { texfolia_prepaid_top_up: id },
      });
      // Stripe accepted the payment, but the response was lost.
      return Response.json(
        { error: { message: "Lost response" } },
        { status: 500 },
      );
    }
    return new Response("Unexpected Stripe request", { status: 404 });
  },
});
const stripe = new Stripe("sk_test_prepaid_fixture", {
  apiVersion: "2026-10-28.endive",
  host: "127.0.0.1",
  port: stripeServer.port,
  protocol: "http",
  maxNetworkRetries: 0,
});
const webhookSecret = "whsec_prepaid_fixture";
const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL,
  secret: "prepaid-integration-test-secret-at-least-32-characters",
  database: drizzleAdapter(db, { provider: "pg", schema }),
  plugins: [
    organization(),
    createBillingPlugin({
      stripeClient: stripe,
      webhookSecret,
      proPriceId: "price_pro_fixture",
      teamPriceId: "price_team_fixture",
      createCustomerOnSignUp: false,
      onStripeEvent: (event) => prepaidStripeEvent(db, event),
    }),
  ],
});

async function webhook(type: string, object: object) {
  const payload = JSON.stringify({
    object: "event",
    id: crypto.randomUUID(),
    type,
    data: { object },
    livemode: false,
  });
  const signature = await stripe.webhooks.generateTestHeaderStringAsync({
    payload,
    secret: webhookSecret,
  });
  const response = await auth.handler(
    new Request("http://localhost:3000/api/auth/stripe/webhook", {
      method: "POST",
      headers: {
        "stripe-signature": signature,
        "content-type": "application/json",
      },
      body: payload,
    }),
  );
  assert.equal(response.status, 200, await response.text());
}

try {
  const scope = await personal("cus_fixture");
  const id = crypto.randomUUID();
  const request = { id, amountCents: 100, savePaymentMethod: true };
  const checkout = await startTopUp(db, scope, request, stripe);
  assert.deepEqual(await startTopUp(db, scope, request, stripe), checkout);
  assert.deepEqual(calls, ["checkout"]);
  assert.equal(await balance(scope), 0n);
  const paid = {
    id: "pi_manual",
    status: "succeeded",
    amount_received: 100,
    currency: "usd",
    customer: "cus_fixture",
    payment_method: "pm_fixture",
    setup_future_usage: "off_session",
    metadata: { texfolia_prepaid_top_up: id },
  };
  await Promise.all([
    webhook("payment_intent.succeeded", paid),
    webhook("payment_intent.succeeded", paid),
  ]);
  assert.equal(await balance(scope), 100n * nanosPerCent);

  const refund = {
    id: "ch_manual",
    payment_intent: "pi_manual",
    amount: 100,
    amount_refunded: 20,
    currency: "usd",
    customer: "cus_fixture",
    metadata: paid.metadata,
  };
  await webhook("charge.refunded", refund);
  await webhook("charge.refunded", refund);
  assert.equal(await balance(scope), 80n * nanosPerCent);
  await reconcileAutoRefills(db, stripe);
  assert.deepEqual(calls, ["checkout"]);

  await saveAutoRefill(db, scope, { thresholdCents: 100, amountCents: 50 });
  await reconcileAutoRefills(db, stripe);
  assert.equal(await balance(scope), 80n * nanosPerCent);
  await reconcileAutoRefills(db, stripe);
  assert.equal(await balance(scope), 130n * nanosPerCent);
  assert.equal(calls.length, 3);
  assert.equal(calls[1], calls[2]);
  await reconcileAutoRefills(db, stripe);
  assert.equal(calls.length, 3);
  await saveAutoRefill(db, scope, null);

  // The compile engine's reported execution time determines the debit. The
  // same wrapper serves both API and saved-project compilation.
  const compile = withPrepaidCompile<string>(
    async () => {
      throw new (await import("#/features/builds/types")).HttpError(
        422,
        "LaTeX failed",
        "",
        {
          engine: "unknown",
          temperature: "unknown",
          inputPrepMs: 9_000,
          compileMs: 1500,
          outputMs: 2_000,
        },
      );
    },
    (operation) => operation(db),
  );
  await assert.rejects(
    () =>
      compile("project", {
        jobId: crypto.randomUUID(),
        userId: scope.referenceId,
        plan: "free",
        attempt: 1,
      }),
    /LaTeX failed/,
  );
  const compileDebit = scaleCost(
    compileRate,
    overageUnits(freeCompileMs, 0n, 1500n),
    msPerHour,
  );
  assert.equal(await balance(scope), 130n * nanosPerCent - compileDebit);

  const aiConfig = {
    stripeKey: "sk_test_fixture",
    priceId: "price_fixture",
    meterEventName: "usage",
  };
  const payer = await aiEntitlement(db, scope.referenceId, null);
  assert(payer.prepaid);
  await getAiSettings(db, scope.referenceId);
  const [run] = await db
    .insert(schema.aiRun)
    .values({
      userId: scope.referenceId,
      clientRunId: crypto.randomUUID(),
      projectId: crypto.randomUUID(),
      model: "provider/model",
      billingReferenceId: scope.referenceId,
      accountId: "fixture",
      gatewayId: "fixture",
      meterEventName: "fixture",
    })
    .returning();
  assert(run);
  const ai = await reserveAiRequest({
    db,
    runId: run.id,
    userId: scope.referenceId,
    payer,
    model: "provider/model",
    reservedTokens: 200,
    reservedNanos: 25_200_000,
  });
  await db
    .update(schema.aiRequest)
    .set({ logId: "log_fixture" })
    .where(eq(schema.aiRequest.id, ai.id));
  await db
    .update(schema.aiRun)
    .set({ status: "succeeded" })
    .where(eq(schema.aiRun.id, run.id));
  const settle = () =>
    reconcileAiUsage({
      db,
      config: aiConfig,
      runId: run.id,
      requestCost: async () => ({
        model: "provider/model",
        cost: 0.01,
        tokensIn: 100,
        tokensOut: 50,
      }),
      report: async () =>
        assert.fail("Prepaid requests must settle through the prepaid ledger"),
    });
  await Promise.all([settle(), settle()]);
  // The gateway logged $0.01 for 150 tokens; overage pays its share of that times the markup.
  assert.equal(aiPrice(10_000_000n), BigInt(Math.round(10_000_000 * aiMarkup)));
  const aiDebit = scaleCost(
    aiPrice(10_000_000n),
    overageUnits(freeAiTokens, 0n, 150n),
    150n,
  );
  assert.equal(
    await balance(scope),
    130n * nanosPerCent - compileDebit - aiDebit,
  );
  const summary = await getPrepaidOverview(db, scope);
  assert.equal(
    summary.usage.find((row) => row.meter === "compile")?.remaining,
    Number(freeCompileMs > 1500n ? freeCompileMs - 1500n : 0n) /
      Number(msPerHour),
  );
  assert.equal(summary.usage.find((row) => row.meter === "ai")?.used, 150);
  assert.equal(
    summary.usage.find((row) => row.meter === "storage")?.remaining,
    free.storageGbMonths,
  );

  const exhausted = await personal();
  // With no credit, a compile gets only the plan's included time.
  const compileQuote = {
    id: crypto.randomUUID(),
    sourceId: "test-build",
    meter: "compile" as const,
    units: freeCompileMs + msPerHour,
    cost: 1_000_000n,
    holdMs: 5000,
  };
  const reserve = () =>
    db.transaction((tx) => reservePrepaidUsage(tx, exhausted, compileQuote));
  assert.equal((await reserve()).units, freeCompileMs);
  await Promise.all(
    [1, 2].map(() =>
      db.transaction((tx) =>
        settlePrepaidUsage(tx, compileQuote.id, freeCompileMs, 1000n),
      ),
    ),
  );
  await assert.rejects(
    reserve,
    (error) => error instanceof BillingError && error.status === 402,
  );
  const aiQuote = {
    ...compileQuote,
    id: crypto.randomUUID(),
    meter: "ai" as const,
    units: freeAiTokens,
  };
  if (freeAiTokens > 0n)
    await db.transaction((tx) => reservePrepaidUsage(tx, exhausted, aiQuote));
  await assert.rejects(
    () =>
      db.transaction((tx) =>
        reservePrepaidUsage(tx, exhausted, {
          ...aiQuote,
          id: crypto.randomUUID(),
          units: 1n,
        }),
      ),
    (error) => error instanceof BillingError && error.status === 402,
  );

  const shared = await personal();
  const oneCent = nanosPerCent;
  await db
    .insert(schema.prepaidAccount)
    .values({ ...shared, balanceNanos: oneCent });
  const quote = {
    id: crypto.randomUUID(),
    sourceId: "concurrent-ai",
    meter: "ai" as const,
    // One token past the allowance costs the one cent there is.
    units: freeAiTokens + 1n,
    cost: (freeAiTokens + 1n) * oneCent,
    holdMs: 60_000,
  };
  const concurrentDb = createDb(connectionString);
  try {
    const admitted = await Promise.allSettled(
      [db, concurrentDb].map((client) =>
        client.transaction((tx) =>
          reservePrepaidUsage(tx, shared, {
            ...quote,
            id: crypto.randomUUID(),
          }),
        ),
      ),
    );
    assert.equal(
      admitted.filter((result) => result.status === "fulfilled").length,
      1,
    );
    const declined = admitted.find((result) => result.status === "rejected");
    assert(declined?.reason instanceof BillingError);
    assert.equal(declined.reason.status, 402);
  } finally {
    await concurrentDb.$client.end();
  }

  const teamId = crypto.randomUUID();
  const team = { referenceId: teamId, organization: true };
  await db.insert(schema.organization).values({
    id: teamId,
    name: "Team fixture",
    slug: teamId,
    createdAt: new Date(),
  });
  const periodStart = new Date("2026-01-10T00:00:00Z");
  const periodEnd = new Date("2026-02-10T00:00:00Z");
  setSystemTime(periodStart);
  await db.insert(schema.subscription).values({
    id: crypto.randomUUID(),
    referenceId: teamId,
    plan: "team",
    status: "active",
    periodStart,
    periodEnd,
  });
  const [project] = await db
    .insert(schema.project)
    .values({
      organizationId: teamId,
      name: "Storage",
    })
    .returning({ id: schema.project.id });
  assert(project);
  await db.transaction(async (tx) => {
    await trackStorageChange(tx, team);
    await tx.insert(schema.projectNode).values({
      projectId: project.id,
      kind: "text",
      name: "main.tex",
      sizeBytes: 6n * bytesPerGb,
      objectKey: "fixtures/source",
    });
  });
  const midpoint = new Date((periodStart.getTime() + periodEnd.getTime()) / 2);
  setSystemTime(midpoint);
  // 6 GB held for half the period is 3 GB-months.
  const teamGbMonths = plans.team.limits.included.storageGbMonths;
  const periodMs = BigInt(periodEnd.getTime() - periodStart.getTime());
  const teamIncluded =
    BigInt(Math.round(teamGbMonths * Number(bytesPerGb))) * periodMs;
  const halfPeriod = 6n * bytesPerGb * BigInt(midpoint.getTime() - periodStart.getTime());
  const storageDebit = (used: bigint, next: bigint) =>
    scaleCost(
      storageRate,
      overageUnits(teamIncluded, used, next),
      bytesPerGb * periodMs,
    );
  const firstHalf = storageDebit(0n, halfPeriod);
  const usage = await getPrepaidOverview(db, team);
  assert.equal(usage.plan, "team");
  assert.deepEqual(
    usage.usage.find((row) => row.meter === "storage"),
    {
      meter: "storage",
      included: teamGbMonths,
      used: 3,
      remaining: Math.max(0, teamGbMonths - 3),
    },
  );
  assert.equal(await balance(team), -firstHalf);
  setSystemTime(periodEnd);
  await db
    .update(schema.subscription)
    .set({
      periodStart: periodEnd,
      periodEnd: new Date("2026-03-10T00:00:00Z"),
    })
    .where(eq(schema.subscription.referenceId, teamId));
  const reset = await getPrepaidOverview(db, team);
  assert.equal(
    reset.usage.find((row) => row.meter === "storage")?.remaining,
    teamGbMonths,
  );
  assert.equal(
    await balance(team),
    -(firstHalf + storageDebit(halfPeriod, halfPeriod)),
  );
  console.info("Prepaid billing integration passed");
} finally {
  setSystemTime();
  stripeServer.stop(true);
  await db.$client.end();
}
