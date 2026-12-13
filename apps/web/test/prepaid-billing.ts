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
  bytesPerGb,
  msPerHour,
  nanosPerCent,
  type PrepaidPricing,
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
const pricing: PrepaidPricing = {
  plans: {
    free: { storageGbMonths: 0.5, compileHours: 1 / 3600, aiTokens: 100 },
    pro: { storageGbMonths: 1, compileHours: 1, aiTokens: 1000 },
    team: { storageGbMonths: 2, compileHours: 2, aiTokens: 10000 },
  },
  storage: { costPerGbMonthUsd: 0.2, markupBps: 50_000 },
  compile: { costPerHourUsd: 0.72, markupBps: 50_000 },
  ai: { routingFeeBps: 500, markupBps: 12_000 },
};
process.env.PREPAID_USAGE_PRICING = JSON.stringify(pricing);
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
    pricing,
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
  assert.equal(await balance(scope), 130n * nanosPerCent - 500_000n);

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
      prepaidMarkupBps: 12_000,
      routingFeeBps: 500,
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
  assert.equal(
    await balance(scope),
    130n * nanosPerCent - 500_000n - 4_200_000n,
  );
  const summary = await getPrepaidOverview(db, scope, pricing);
  assert.equal(
    summary.usage.find((row) => row.meter === "compile")?.remaining,
    0,
  );
  assert.equal(summary.usage.find((row) => row.meter === "ai")?.used, 150);
  assert.equal(
    summary.usage.find((row) => row.meter === "storage")?.remaining,
    0.5,
  );

  const exhausted = await personal();
  const compileQuote = {
    id: crypto.randomUUID(),
    sourceId: "test-build",
    meter: "compile" as const,
    units: msPerHour,
    cost: 1_000_000n,
    holdMs: 5000,
  };
  const reserve = () =>
    db.transaction((tx) =>
      reservePrepaidUsage(tx, exhausted, pricing, compileQuote),
    );
  assert.equal((await reserve()).units, 1000n);
  await Promise.all(
    [1, 2].map(() =>
      db.transaction((tx) =>
        settlePrepaidUsage(tx, compileQuote.id, 1000n, 1000n),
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
    units: 100n,
  };
  await db.transaction((tx) =>
    reservePrepaidUsage(tx, exhausted, pricing, aiQuote),
  );
  await assert.rejects(
    () =>
      db.transaction((tx) =>
        reservePrepaidUsage(tx, exhausted, pricing, {
          ...aiQuote,
          id: crypto.randomUUID(),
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
    units: 101n,
    cost: 101n * oneCent,
    holdMs: 60_000,
  };
  const concurrentDb = createDb(connectionString);
  try {
    const admitted = await Promise.allSettled(
      [db, concurrentDb].map((client) =>
        client.transaction((tx) =>
          reservePrepaidUsage(tx, shared, pricing, {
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
  const usage = await getPrepaidOverview(db, team, pricing);
  assert.equal(usage.plan, "team");
  assert.deepEqual(
    usage.usage.find((row) => row.meter === "storage"),
    {
      meter: "storage",
      included: 2,
      used: 3,
      remaining: 0,
    },
  );
  assert.equal(await balance(team), -1_000_000_000n);
  setSystemTime(periodEnd);
  await db
    .update(schema.subscription)
    .set({
      periodStart: periodEnd,
      periodEnd: new Date("2026-03-10T00:00:00Z"),
    })
    .where(eq(schema.subscription.referenceId, teamId));
  const reset = await getPrepaidOverview(db, team, pricing);
  assert.equal(
    reset.usage.find((row) => row.meter === "storage")?.remaining,
    2,
  );
  assert.equal(await balance(team), -4_000_000_000n);
  console.info("Prepaid billing integration passed");
} finally {
  setSystemTime();
  stripeServer.stop(true);
  await db.$client.end();
}
