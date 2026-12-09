import { setSystemTime, spyOn } from "bun:test";
import assert from "node:assert/strict";

import {
  aiOrganizationSettings,
  aiRequest,
  aiRun,
  aiSettings,
  aiThread,
  member,
  organization,
  organizationAuditEvent,
  project,
  subscription,
  user,
} from "@texfolia/db/schema";
import { and, eq, inArray, sql } from "drizzle-orm";

import {
  type AiConfig,
  type AiFetch,
  gatewayRequestCost,
} from "#/lib/ai/gateway.server";
import {
  saveOrganizationAiChatTitles,
  saveOrganizationAiMember,
  saveOrganizationAiModels,
} from "#/lib/billing/ai-controls";
import { aiEntitlement, compilePlan } from "#/lib/billing/entitlements";
import {
  aiSpend,
  deleteOldAiUsage,
  ensureAiSubscription,
  forgetAiSubscription,
  getAiSettings,
  getOrganizationAiSettings,
  type MeterReporter,
  organizationAllowsModel,
  reconcileAiUsage,
  recordRunUsage,
  reserveAiRequest,
} from "#/lib/billing/metering";
import {
  billingOverview,
  paymentIssues,
  saveOrganizationAiCap,
} from "#/lib/billing/overview";
import { reconcileTeamSeats } from "#/lib/billing/seats";
import { BillingError, markedUpNanos, nanoDollars } from "#/lib/billing/usage";
import { formatUsageRunsCsv } from "#/lib/billing/usage-analytics";
import { getUsageDashboard } from "#/lib/billing/usage-analytics.server";
import {
  exportUsageRuns,
  getUsageRunRequests,
  getUsageRuns,
} from "#/lib/billing/usage-runs.server";

import { testDatabase } from "./test-database";

const { db } = await testDatabase();
const rejectApiCall = () => {
  throw new Error("AI billing tests must not make external API calls");
};
const outbound = spyOn(globalThis, "fetch").mockImplementation(
  Object.assign(rejectApiCall, { preconnect: rejectApiCall }),
);
const userId = crypto.randomUUID();
const freeId = crypto.randomUUID();
const teamId = crypto.randomUUID();
const orgId = crypto.randomUUID();
const runIds: string[] = [];
const subscriptionIds: string[] = [];
const config: AiConfig = {
  accountId: "a".repeat(32),
  gatewayId: "test",
  apiToken: "test-only",
  stripeKey: "sk_test_fixture",
  priceId: "price_ai",
  meterEventName: "ai_nanos",
};
const events: Parameters<MeterReporter>[0][] = [];
let logCalls = 0;
let missingCost = false;
const fetcher: AiFetch = async (input) => {
  logCalls++;
  const logId = new URL(String(input)).pathname.split("/").at(-1);
  return Response.json({
    success: true,
    result: {
      id: logId,
      model: "@cf/test/model",
      provider: "workers-ai",
      tokens_in: 100,
      tokens_out: 50,
      ...(missingCost ? {} : { cost: 0.01 }),
    },
  });
};
const requestCost = gatewayRequestCost(config, fetcher);
const report: MeterReporter = async (event) => {
  events.push(event);
};
async function run(
  status: "running" | "succeeded" | "failed" | "aborted" = "succeeded",
  payer = { customerId: "cus_pro", subscriptionId: "sub_pro" },
  fields: Partial<typeof aiRun.$inferInsert> = {},
) {
  const id = crypto.randomUUID();
  runIds.push(id);
  await db.insert(aiRun).values({
    id,
    userId,
    clientRunId: id,
    projectId: crypto.randomUUID(),
    ...fields,
    model: "@cf/test/model",
    stripeCustomerId: payer.customerId,
    stripeSubscriptionId: payer.subscriptionId,
    accountId: config.accountId,
    gatewayId: config.gatewayId,
    meterEventName: config.meterEventName,
    status,
    finishedAt: status === "running" ? null : new Date(),
  });
  return id;
}
async function request(
  runId: string,
  options: Partial<typeof aiRequest.$inferInsert> = {},
) {
  const [row] = await db
    .insert(aiRequest)
    .values({
      runId,
      model: "@cf/test/model",
      logId: crypto.randomUUID(),
      reservedNanos: nanoDollars,
      ...options,
    })
    .returning();
  assert(row);
  return row;
}
async function retry(id: string) {
  await db
    .update(aiRequest)
    .set({ nextAttemptAt: new Date(0) })
    .where(eq(aiRequest.id, id));
}
async function row(id: string) {
  const [found] = await db.select().from(aiRequest).where(eq(aiRequest.id, id));
  assert(found);
  return found;
}
try {
  await db.insert(user).values(
    [userId, freeId, teamId].map((id) => ({
      id,
      name: "AI billing fixture",
      email: `${id}@example.com`,
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    })),
  );
  await assert.rejects(
    aiEntitlement(db, freeId, null),
    (e) => e instanceof BillingError && e.status === 403,
  );
  const subId = crypto.randomUUID();
  subscriptionIds.push(subId);
  await db.insert(subscription).values({
    id: subId,
    referenceId: userId,
    plan: "pro",
    status: "active",
    stripeCustomerId: "cus_pro",
    stripeSubscriptionId: "sub_pro",
  });
  assert.deepEqual(await aiEntitlement(db, userId, null), {
    customerId: "cus_pro",
    subscriptionId: "sub_pro",
    organizationId: null,
  });
  await db
    .insert(organization)
    .values({ id: orgId, name: "AI team", slug: orgId, createdAt: new Date() });
  await db.insert(member).values({
    id: crypto.randomUUID(),
    organizationId: orgId,
    userId: teamId,
    role: "member",
    createdAt: new Date(),
  });
  const teamSub = crypto.randomUUID();
  subscriptionIds.push(teamSub);
  await db.insert(subscription).values({
    id: teamSub,
    referenceId: orgId,
    plan: "pro",
    status: "active",
    stripeCustomerId: "cus_team",
    stripeSubscriptionId: "sub_team",
  });
  assert.deepEqual(await aiEntitlement(db, teamId, orgId), {
    customerId: "cus_team",
    subscriptionId: "sub_team",
    organizationId: orgId,
  });
  // The organization pays only in its own projects, never as a fallback.
  await assert.rejects(
    aiEntitlement(db, teamId, null),
    (e) => e instanceof BillingError && e.status === 403,
  );
  await assert.rejects(
    aiEntitlement(db, teamId, crypto.randomUUID()),
    (e) => e instanceof BillingError && e.status === 403,
  );
  // Outside its organization, a Pro member pays for themselves.
  assert.equal(
    (await aiEntitlement(db, userId, orgId)).customerId,
    "cus_pro",
    "a non-member never bills the project's organization",
  );
  await db
    .update(subscription)
    .set({ periodEnd: new Date(Date.now() - 60_000) })
    .where(eq(subscription.id, teamSub));
  await assert.rejects(aiEntitlement(db, teamId, orgId));
  await db
    .update(subscription)
    .set({ periodEnd: null })
    .where(eq(subscription.id, teamSub));
  // past_due keeps access while Stripe retries; unpaid and ended ones do not.
  for (const [status, entitled] of [
    ["past_due", true],
    ["unpaid", false],
    ["canceled", false],
    ["incomplete", false],
    ["paused", false],
  ] as const) {
    await db
      .update(subscription)
      .set({ status })
      .where(eq(subscription.id, teamSub));
    if (entitled) {
      assert.equal(
        (await aiEntitlement(db, teamId, orgId)).customerId,
        "cus_team",
        `${status} keeps AI`,
      );
      assert.equal(await compilePlan(db, teamId), "team", `${status} compiles`);
    } else {
      await assert.rejects(
        aiEntitlement(db, teamId, orgId),
        (e) => e instanceof BillingError && e.status === 403,
        `${status} has no AI`,
      );
      assert.equal(await compilePlan(db, teamId), "free", `${status} is free`);
    }
  }
  await db
    .update(subscription)
    .set({ status: "active" })
    .where(eq(subscription.id, teamSub));
  await db.delete(member).where(eq(member.userId, teamId));
  await assert.rejects(aiEntitlement(db, teamId, orgId));
  assert.equal(
    (await getAiSettings(db, userId)).monthlyCapNanos,
    20 * nanoDollars,
  );
  assert.equal(markedUpNanos(10_000_000), 12_000_000);
  for (const outcome of ["succeeded", "failed", "aborted"] as const) {
    const id = await run(outcome);
    const first = await request(id);
    const second = await request(id);
    const before = events.length;
    await reconcileAiUsage({ db, config, runId: id, requestCost, report });
    assert.equal(
      events.length,
      before + 2,
      `${outcome} usage is billed after the run`,
    );
    for (const saved of [await row(first.id), await row(second.id)]) {
      assert.equal(saved.status, "reported");
      assert.equal(saved.baseCostNanos, 10_000_000);
      assert.equal(saved.chargedNanos, 12_000_000);
      assert.equal(saved.inputTokens, 100);
    }
    assert.equal(events.at(-1)?.payload.value, "12000000");
    assert.equal(events.at(-1)?.payload.stripe_customer_id, "cus_pro");
    await reconcileAiUsage({ db, config, runId: id, requestCost, report });
    assert.equal(
      events.length,
      before + 2,
      "already reported requests are not reported again",
    );
  }
  const stripeCalls: string[] = [];
  const attachedItems: unknown[] = [];
  let itemPrice = "price_other";
  const call =
    <T>(name: string, result: (...args: unknown[]) => T) =>
    async (...args: unknown[]) => {
      stripeCalls.push(name);
      return result(...args);
    };
  let stripeStatus = "active";
  const stripe = {
    prices: {
      retrieve: call("price", () => ({
        id: "price_ai",
        currency: "usd",
        unit_amount_decimal: "0.0000001",
        tax_behavior: "exclusive",
        recurring: {
          interval: "month",
          interval_count: 1,
          usage_type: "metered",
          meter: "mtr_ai",
        },
      })),
    },
    subscriptions: {
      retrieve: call("subscription", () => ({
        id: "sub_pro",
        customer: "cus_pro",
        status: stripeStatus,
        automatic_tax: { enabled: true },
        items: { data: [{ price: { id: itemPrice } }] },
      })),
    },
    billing: {
      meters: {
        retrieve: call("meter", () => ({
          event_name: "ai_nanos",
          status: "active",
          default_aggregation: { formula: "sum" },
          customer_mapping: {
            type: "by_id",
            event_payload_key: "stripe_customer_id",
          },
          value_settings: { event_payload_key: "value" },
          event_time_window: null,
        })),
      },
    },
    subscriptionItems: {
      create: call("attach", (params) => {
        attachedItems.push(params);
        itemPrice = "price_ai";
      }),
    },
  } as unknown as NonNullable<
    Parameters<typeof ensureAiSubscription>[0]["stripe"]
  >;
  const ensure = async (
    changes: Partial<Parameters<typeof ensureAiSubscription>[0]> = {},
  ) => {
    stripeCalls.length = 0;
    await ensureAiSubscription({
      db,
      config,
      payer: {
        customerId: "cus_pro",
        subscriptionId: "sub_pro",
        organizationId: null,
      },
      stripe,
      ...changes,
    });
    return [...stripeCalls];
  };
  await forgetAiSubscription(db, "sub_pro");
  assert.deepEqual(await ensure(), [
    "price",
    "subscription",
    "meter",
    "attach",
  ]);
  assert.deepEqual(
    attachedItems,
    [
      {
        subscription: "sub_pro",
        price: "price_ai",
        proration_behavior: "none",
      },
    ],
    "metered AI item attaches cleanly to a tax-enabled subscription without overriding automatic_tax",
  );
  assert.deepEqual(
    await ensure(),
    [],
    "an attached price needs no Stripe call",
  );
  assert.deepEqual(
    await ensure({ config: { ...config, meterEventName: "ai_nanos" } }),
    [],
  );
  await assert.rejects(
    ensure({ config: { ...config, meterEventName: "changed" } }),
    (e) => e instanceof BillingError && e.status === 503,
    "a changed meter is checked",
  );
  await assert.rejects(
    ensure({
      payer: {
        customerId: "cus_other",
        subscriptionId: "sub_pro",
        organizationId: null,
      },
    }),
    (e) => e instanceof BillingError && e.status === 409,
    "another customer's attachment does not count",
  );
  await forgetAiSubscription(db, "sub_pro");
  assert.deepEqual(
    await ensure(),
    ["price", "subscription", "meter"],
    "a changed subscription is checked again, and not attached twice",
  );
  stripeStatus = "past_due";
  await forgetAiSubscription(db, "sub_pro");
  assert.equal(
    (await ensure()).length,
    3,
    "a past_due subscription still meters AI while Stripe retries",
  );
  stripeStatus = "unpaid";
  await forgetAiSubscription(db, "sub_pro");
  await assert.rejects(
    ensure(),
    (e) => e instanceof BillingError && e.status === 409,
    "an unpaid subscription is not metered",
  );
  stripeStatus = "active";
  await forgetAiSubscription(db, "sub_pro");
  await ensure();
  setSystemTime(Date.now() + 25 * 60 * 60_000);
  try {
    assert.equal((await ensure()).length, 3, "attachments last a day");
  } finally {
    setSystemTime();
  }
  await forgetAiSubscription(db, "sub_pro");
  const active = await run("running");
  const activeRequest = await request(active);
  await reconcileAiUsage({ db, config, runId: active, requestCost, report });
  assert.equal(
    (await row(activeRequest.id)).attempts,
    0,
    "running usage waits for run completion",
  );
  await db
    .update(aiRun)
    .set({ createdAt: new Date(Date.now() - 11 * 60_000) })
    .where(eq(aiRun.id, active));
  await reconcileAiUsage({ db, config, runId: active, requestCost, report });
  assert.equal(
    (await row(activeRequest.id)).status,
    "reported",
    "crashed workers are reconciled",
  );

  const failed = await run("failed");
  const failedRequest = await request(failed);
  const attempts: string[] = [];
  const brokenReport: MeterReporter = async (event) => {
    attempts.push(event.identifier);
    if (attempts.length === 1) throw new Error("Stripe response lost");
  };
  await reconcileAiUsage({
    db,
    config,
    runId: failed,
    requestCost,
    report: brokenReport,
  });
  assert.equal((await row(failedRequest.id)).status, "priced");
  assert.equal((await row(failedRequest.id)).chargedNanos, 12_000_000);
  const callsBeforeRetry = logCalls;
  await retry(failedRequest.id);
  await reconcileAiUsage({
    db,
    config,
    runId: failed,
    requestCost,
    report: brokenReport,
  });
  assert.equal(
    logCalls,
    callsBeforeRetry,
    "Stripe retry uses the persisted price",
  );
  assert.equal(
    attempts[0],
    attempts[1],
    "Stripe retry preserves event identifier",
  );
  assert.equal((await row(failedRequest.id)).status, "reported");

  const missing = await run("aborted");
  const missingRequest = await request(missing);
  missingCost = true;
  const eventsBefore = events.length;
  await reconcileAiUsage({ db, config, runId: missing, requestCost, report });
  assert.equal((await row(missingRequest.id)).chargedNanos, null);
  assert.equal(
    events.length,
    eventsBefore,
    "missing costs are never guessed or sent to Stripe",
  );
  missingCost = false;
  await retry(missingRequest.id);
  await reconcileAiUsage({ db, config, runId: missing, requestCost, report });
  assert.equal(
    (await row(missingRequest.id)).status,
    "reported",
    "delayed log eventually bills",
  );
  const unpriced = await run("failed");
  const unpricedRequest = await request(unpriced, { attempts: 11 });
  missingCost = true;
  await reconcileAiUsage({ db, config, runId: unpriced, requestCost, report });
  assert.equal((await row(unpricedRequest.id)).status, "needs_review");
  assert.equal((await row(unpricedRequest.id)).chargedNanos, null);
  const lost = await run("aborted");
  const lostRequest = await request(lost, { logId: null, attempts: 11 });
  setSystemTime(Date.now() - 60_000);
  try {
    await reconcileAiUsage({ db, config, runId: lost, requestCost, report });
  } finally {
    setSystemTime();
  }
  assert.equal((await row(lostRequest.id)).status, "needs_review");
  const scheduled = await run();
  const scheduledRequest = await request(scheduled, {
    nextAttemptAt: new Date(Date.now() + 10 * 60_000),
  });
  const beforeScheduled = events.length;
  setSystemTime(Date.now() + 3600_000);
  try {
    await reconcileAiUsage({
      db,
      config,
      runId: scheduled,
      requestCost,
      report,
    });
  } finally {
    setSystemTime();
  }
  assert.equal(
    (await row(scheduledRequest.id)).attempts,
    0,
    "an application clock ahead of Postgres must not bypass retry backoff",
  );
  assert.equal(events.length, beforeScheduled);
  assert(
    (await aiSpend(db, userId)).reserved >= 2 * nanoDollars,
    "unresolved provider calls retain their reservation",
  );

  const parallelRun = await run();
  const parallel = await request(parallelRun);
  missingCost = false;
  const eventCount = events.length;
  await Promise.all([
    reconcileAiUsage({ db, config, runId: parallelRun, requestCost, report }),
    reconcileAiUsage({ db, config, runId: parallelRun, requestCost, report }),
  ]);
  assert.equal(
    events.length,
    eventCount + 1,
    "concurrent reconcilers claim one lease",
  );
  assert.equal((await row(parallel.id)).status, "reported");
  const uncertainRun = await run("failed");
  const uncertain = await request(uncertainRun, {
    status: "priced",
    chargedNanos: 12_000_000,
    baseCostNanos: 10_000_000,
    reportStartedAt: new Date(Date.now() - 25 * 3600_000),
  });
  const beforeUncertain = events.length;
  await reconcileAiUsage({
    db,
    config,
    runId: uncertainRun,
    requestCost,
    report,
  });
  assert.equal((await row(uncertain.id)).status, "needs_review");
  assert.equal(
    events.length,
    beforeUncertain,
    "an uncertain delivery beyond Stripe's deduplication window is never replayed automatically",
  );
  const zeroRun = await run();
  const zero = await request(zeroRun);
  const zeroFetcher: AiFetch = async () =>
    Response.json({
      success: true,
      result: {
        id: zero.logId,
        model: zero.model,
        cost: 0,
        tokens_in: 0,
        tokens_out: 0,
      },
    });
  await reconcileAiUsage({
    db,
    config,
    runId: zeroRun,
    requestCost: gatewayRequestCost(config, zeroFetcher),
    report,
  });
  assert.equal((await row(zero.id)).status, "reported");
  assert.equal((await row(zero.id)).chargedNanos, 0);
  assert.equal(
    events.length,
    beforeUncertain,
    "genuine zero-cost usage is recorded without a Stripe event",
  );
  const proPayer = {
    customerId: "cus_pro",
    subscriptionId: "sub_pro",
    organizationId: null,
  };
  const budget = await run("running");
  await db
    .update(aiSettings)
    .set({
      monthlyCapNanos:
        (await aiSpend(db, userId)).spent +
        (await aiSpend(db, userId)).reserved +
        10 * nanoDollars,
    })
    .where(eq(aiSettings.userId, userId));
  const reservations = await Promise.allSettled(
    [1, 2].map(() =>
      reserveAiRequest({
        db,
        runId: budget,
        userId,
        payer: proPayer,
        model: "@cf/test/model",
        reservedNanos: 6 * nanoDollars,
      }),
    ),
  );
  assert.equal(
    reservations.filter((r) => r.status === "fulfilled").length,
    1,
    "concurrent calls cannot overspend the remaining cap",
  );
  assert.equal(reservations.filter((r) => r.status === "rejected").length, 1);
  await assert.rejects(
    reserveAiRequest({
      db,
      runId: budget,
      userId,
      payer: { ...proPayer, customerId: "cus_other" },
      model: "@cf/test/model",
      reservedNanos: 1,
    }),
    (e) => e instanceof BillingError && e.status === 409,
    "reservations are keyed to the run's payer",
  );
  // Monthly totals skip runs that started more than a day before the month,
  // which only holds while no run reserves for longer than that.
  const stale = await run("running");
  await db
    .update(aiRun)
    .set({ createdAt: new Date(Date.now() - 25 * 60 * 60_000) })
    .where(eq(aiRun.id, stale));
  await assert.rejects(
    reserveAiRequest({
      db,
      runId: stale,
      userId,
      payer: proPayer,
      model: "@cf/test/model",
      reservedNanos: 1,
    }),
    (e) => e instanceof BillingError && e.status === 409,
    "a run older than the reservation window cannot reserve",
  );
  // The organization's cap bounds every member billed to it, whatever
  // each member's own cap.
  const orgPayer = {
    customerId: "cus_team",
    subscriptionId: "sub_team",
    organizationId: orgId,
  };
  assert.equal(
    (await getOrganizationAiSettings(db, orgId)).monthlyCapNanos,
    100 * nanoDollars,
  );
  await db
    .update(aiOrganizationSettings)
    .set({ monthlyCapNanos: 5 * nanoDollars })
    .where(eq(aiOrganizationSettings.organizationId, orgId));
  await db
    .update(aiSettings)
    .set({ monthlyCapNanos: 10_000 * nanoDollars })
    .where(eq(aiSettings.userId, userId));
  const orgRun = await run("running", orgPayer);
  await reserveAiRequest({
    db,
    runId: orgRun,
    userId,
    payer: orgPayer,
    model: "@cf/test/model",
    reservedNanos: 4 * nanoDollars,
  });
  await assert.rejects(
    reserveAiRequest({
      db,
      runId: orgRun,
      userId,
      payer: orgPayer,
      model: "@cf/test/model",
      reservedNanos: 2 * nanoDollars,
    }),
    (e) => e instanceof BillingError && e.status === 402,
    "an organization's cap is shared, not raised by a member's own cap",
  );

  // Only the organization's owners and admins change its cap or see its spend.
  const insertMember = (id: string, role: string) =>
    db.insert(member).values({
      id: crypto.randomUUID(),
      organizationId: orgId,
      userId: id,
      role,
      createdAt: new Date(),
    });
  await insertMember(teamId, "member");
  await insertMember(userId, "admin");
  for (const id of [teamId, freeId])
    await assert.rejects(
      saveOrganizationAiCap(db, {
        userId: id,
        organizationId: orgId,
        dollars: 10_000,
      }),
      (e) => e instanceof BillingError && e.status === 403,
    );
  await saveOrganizationAiCap(db, {
    userId,
    organizationId: orgId,
    dollars: 6,
  });
  await reserveAiRequest({
    db,
    runId: orgRun,
    userId,
    payer: orgPayer,
    model: "@cf/test/model",
    reservedNanos: 2 * nanoDollars,
  });
  const overview = (id: string) =>
    billingOverview(db, { userId: id, organizationId: orgId });
  assert.deepEqual((await overview(userId)).ai, {
    monthlyCapDollars: 6,
    spentDollars: 0,
    reservedDollars: 6,
  });
  assert.equal((await overview(teamId)).ai, null);

  // Organization AI controls (NAT-605): checked on every reservation billed
  // to the organization.
  await saveOrganizationAiCap(db, {
    userId,
    organizationId: orgId,
    dollars: 1000,
  });
  const controlsFor = (
    actor: string,
    memberId: string,
    assistantEnabled: boolean,
    monthlyCapDollars: number | null,
  ) =>
    saveOrganizationAiMember(db, {
      userId: actor,
      organizationId: orgId,
      memberId,
      assistantEnabled,
      monthlyCapDollars,
    });
  await assert.rejects(
    controlsFor(teamId, teamId, true, 1000),
    (e) => e instanceof BillingError && e.status === 403,
    "members cannot change AI controls",
  );
  await assert.rejects(
    controlsFor(userId, freeId, true, null),
    (e) => e instanceof BillingError && e.status === 404,
  );
  // As Better Auth does for member updates, admins manage anyone but owners.
  await controlsFor(userId, userId, true, null);
  await insertMember(freeId, "owner");
  await assert.rejects(
    controlsFor(userId, freeId, true, null),
    (e) => e instanceof BillingError && e.status === 403,
    "only owners change an owner's AI controls",
  );
  await controlsFor(freeId, userId, true, null);
  await db.delete(member).where(eq(member.userId, freeId));
  await getAiSettings(db, teamId);
  const orgProject = crypto.randomUUID();
  await db
    .insert(project)
    .values({ id: orgProject, organizationId: orgId, name: "Org paper" });
  const [privateChat, sharedChat] = await db
    .insert(aiThread)
    .values([
      { userId: teamId, projectId: orgProject, title: "Secret plans" },
      {
        userId: teamId,
        projectId: orgProject,
        title: "Shared notes",
        visibility: "shared",
      },
    ])
    .returning();
  assert(privateChat && sharedChat);
  const teamRun = await run("running", orgPayer, {
    userId: teamId,
    projectId: orgProject,
    threadId: privateChat.id,
  });
  const reserveFor = (nanos: number, model = "@cf/test/model") =>
    reserveAiRequest({
      db,
      runId: teamRun,
      userId: teamId,
      payer: orgPayer,
      model,
      reservedNanos: nanos,
    });
  await controlsFor(userId, teamId, true, 3);
  const capped = await reserveFor(2 * nanoDollars);
  await assert.rejects(
    reserveFor(2 * nanoDollars),
    (e) => e instanceof BillingError && e.status === 402,
    "a member cap bounds the member's usage billed to the organization",
  );
  await controlsFor(userId, teamId, false, null);
  await assert.rejects(
    reserveFor(1),
    (e) => e instanceof BillingError && e.status === 403,
    "turning the assistant off stops the member's next request",
  );
  await controlsFor(userId, teamId, true, null);
  await saveOrganizationAiModels(db, {
    userId,
    organizationId: orgId,
    models: ["@cf/test/other", "@cf/test/other"],
  });
  assert.deepEqual((await getOrganizationAiSettings(db, orgId)).allowedModels, [
    "@cf/test/other",
  ]);
  await assert.rejects(
    reserveFor(1),
    (e) =>
      e instanceof BillingError &&
      e.status === 403 &&
      e.message.includes("@cf/test/model") &&
      e.message.includes("owner or admin"),
    "a model outside the organization's list is refused, naming the model",
  );
  await reserveFor(1, "@cf/test/other");
  assert(organizationAllowsModel(null, "anything"));
  await saveOrganizationAiModels(db, {
    userId,
    organizationId: orgId,
    models: null,
  });
  // A member's own projects are billed to them, so the controls do not apply.
  await controlsFor(userId, teamId, false, 0);
  await reserveAiRequest({
    db,
    runId: budget,
    userId,
    payer: proPayer,
    model: "@cf/test/model",
    reservedNanos: 1,
  });
  await controlsFor(userId, teamId, true, null);
  const auditActions = new Set(
    (
      await db
        .select({ action: organizationAuditEvent.action })
        .from(organizationAuditEvent)
        .where(eq(organizationAuditEvent.organizationId, orgId))
    ).map((event) => event.action),
  );
  assert(auditActions.has("billing.ai_member_updated"));
  assert(auditActions.has("billing.ai_models_updated"));

  // Pricing records the provider; the stream records the cache counts the
  // provider reported. Nothing derived is stored.
  await recordRunUsage(db, {
    runId: teamRun,
    requestId: capped.id,
    usage: {
      promptTokens: 1200,
      completionTokens: 80,
      promptTokensDetails: { cachedTokens: 1000, cacheWriteTokens: 100 },
    },
  });
  await db
    .update(aiRequest)
    .set({ logId: sql`gen_random_uuid()::text` })
    .where(eq(aiRequest.runId, teamRun));
  await db
    .update(aiRun)
    .set({ status: "succeeded" })
    .where(eq(aiRun.id, teamRun));
  await reconcileAiUsage({ db, config, runId: teamRun, requestCost, report });
  const priced = await row(capped.id);
  assert.equal(priced.provider, "workers-ai");
  assert.equal(priced.cachedInputTokens, 1000);
  assert.equal(priced.cacheWriteInputTokens, 100);

  // The usage page: provider breakdown, caching, controls, and runs.
  const dashboard = await getUsageDashboard(db, {
    userId,
    organizationId: orgId,
    stripe: null,
    models: async () => [
      {
        id: "@cf/test/model",
        name: "Test model",
        inputPrice: 3e-6,
        outputPrice: 1.5e-5,
        cacheReadPrice: 3e-7,
        cacheWritePrice: 3.75e-6,
      },
    ],
  });
  const workersAi = dashboard.ai.byProvider.find(
    (r) => r.provider === "workers-ai",
  );
  assert(workersAi && workersAi.requests >= 2);
  assert.equal(dashboard.ai.cache.cachedInputTokens, 1000);
  // Computed on read from catalog prices: 1,000 reads save $2.70/M each, 100
  // writes cost $0.75/M more, plus the 20% markup.
  assert.equal(dashboard.ai.cacheSavingsDollars, 0.00315);
  assert.equal(workersAi.cacheSavingsDollars, 0.00315);
  assert.equal(
    dashboard.ai.byModel.find((r) => r.model === "@cf/test/model")
      ?.cacheSavingsDollars,
    0.00315,
  );
  assert.equal(dashboard.ai.cache.hitRatePercent, 100);
  assert.equal(dashboard.controls?.models?.[0]?.id, "@cf/test/model");
  assert.equal(
    dashboard.controls?.members.find((m) => m.userId === teamId)
      ?.monthlyCapDollars,
    null,
  );
  const filtered = await getUsageDashboard(db, {
    userId,
    organizationId: orgId,
    provider: "nobody",
    stripe: null,
  });
  assert.equal(filtered.ai.byModel.length, 0);
  assert.equal(filtered.controls?.models, null);
  assert.equal(
    filtered.ai.cacheSavingsDollars,
    null,
    "no catalog, no estimate",
  );
  await assert.rejects(
    getUsageDashboard(db, { userId: teamId, organizationId: orgId }),
    (e) => e instanceof BillingError && e.status === 403,
  );

  for (let index = 0; index < 3; index++)
    await run("succeeded", orgPayer, {
      userId: teamId,
      projectId: orgProject,
      threadId: sharedChat.id,
      createdAt: new Date(Date.now() - (index + 1) * 1000),
    });
  const runsPage = (cursor?: string, filters = {}) =>
    getUsageRuns(db, {
      userId,
      organizationId: orgId,
      filters: { memberId: teamId, ...filters },
      cursor,
      limit: 2,
    });
  const first = await runsPage();
  assert.equal(first.runs.length, 2);
  assert(first.nextCursor);
  const second = await runsPage(first.nextCursor);
  assert.equal(second.runs.length, 2);
  assert.equal(second.nextCursor, null);
  const seen = [...first.runs, ...second.runs];
  assert.equal(new Set(seen.map((r) => r.id)).size, 4, "pages do not overlap");
  const privateRun = seen.find((r) => r.id === teamRun);
  assert.equal(privateRun?.chatTitle, "Private chat");
  assert.equal(privateRun?.provider, "workers-ai");
  assert.equal(privateRun?.cachedInputTokens, 1000);
  assert(seen.some((r) => r.chatTitle === "Shared notes"));
  // An owner or admin can show private chat titles; members are told in chat.
  const chatTitles = (actor: string, privateChatTitlesVisible: boolean) =>
    saveOrganizationAiChatTitles(db, {
      userId: actor,
      organizationId: orgId,
      privateChatTitlesVisible,
    });
  await assert.rejects(
    chatTitles(teamId, true),
    (e) => e instanceof BillingError && e.status === 403,
  );
  await chatTitles(userId, true);
  assert.equal(
    (await runsPage(undefined, { threadId: privateChat.id })).runs[0]
      ?.chatTitle,
    "Secret plans",
  );
  await chatTitles(userId, false);
  const [titlesEvent] = await db
    .select({ metadata: organizationAuditEvent.metadata })
    .from(organizationAuditEvent)
    .where(
      and(
        eq(organizationAuditEvent.organizationId, orgId),
        eq(organizationAuditEvent.action, "billing.ai_chat_titles_updated"),
      ),
    )
    .limit(1);
  assert(titlesEvent);
  assert.equal(
    (await runsPage(undefined, { provider: "workers-ai" })).runs.length,
    1,
  );
  const byModel = await runsPage(undefined, { model: "@cf/test/model" });
  assert.equal(byModel.runs.length, 2);
  assert(byModel.runs.every((r) => r.model === "@cf/test/model"));
  assert.equal(
    (await runsPage(undefined, { model: "@cf/test/missing" })).runs.length,
    0,
  );
  assert.equal(
    (await runsPage(undefined, { threadId: "not-a-uuid" })).runs.length,
    0,
  );
  await assert.rejects(
    runsPage("bogus"),
    (e) => e instanceof BillingError && e.status === 400,
  );
  // The member sees their own runs, with their own chat titles.
  const own = await getUsageRuns(db, { userId: teamId });
  assert.equal(
    own.runs.find((r) => r.id === teamRun)?.chatTitle,
    "Secret plans",
  );
  const requests = await getUsageRunRequests(db, {
    userId,
    organizationId: orgId,
    runId: teamRun,
  });
  assert.equal(requests.length, 2);
  assert.equal(requests[0]?.provider, "workers-ai");
  await assert.rejects(
    getUsageRunRequests(db, { userId: freeId, runId: teamRun }),
    (e) => e instanceof BillingError && e.status === 404,
    "a run outside the viewer's scope is not found",
  );
  const csv = formatUsageRunsCsv(
    (await exportUsageRuns(db, { userId, organizationId: orgId })).runs,
    "AI team",
  );
  assert(csv.includes("Private chat") && !csv.includes("Secret plans"));

  // A lapsed paid period no longer grants its compile plan.
  assert.equal(await compilePlan(db, teamId), "team");
  await db
    .update(subscription)
    .set({ periodEnd: new Date(Date.now() - 60_000) })
    .where(eq(subscription.id, teamSub));
  assert.equal(await compilePlan(db, teamId), "free");

  // A missed seat sync is repaired from membership (two members now).
  const seatSub = crypto.randomUUID();
  subscriptionIds.push(seatSub);
  await db.insert(subscription).values({
    id: seatSub,
    referenceId: orgId,
    plan: "team",
    status: "past_due",
    seats: 5,
    stripeCustomerId: "cus_seats",
    stripeSubscriptionId: "sub_seats",
  });
  let stripeSeats = 7;
  let failUpdate = false;
  const seatUpdates: unknown[] = [];
  const seatLogs: { level: string; message: string }[] = [];
  const seatStripe = {
    subscriptions: {
      retrieve: async (id: string) =>
        id === "sub_seats"
          ? {
              id,
              status: "active",
              items: {
                data: [
                  {
                    id: "si_seats",
                    price: { id: "price_team" },
                    quantity: stripeSeats,
                  },
                  { id: "si_ai", price: { id: "price_ai" } },
                ],
              },
            }
          : // Other suites' rows sharing this database are left alone.
            { id, status: "canceled", items: { data: [] } },
      update: async (id: string, params: { items: { quantity: number }[] }) => {
        seatUpdates.push(params);
        if (failUpdate) throw new Error("Stripe is down");
        stripeSeats = params.items[0]!.quantity;
        return {
          id,
          items: {
            data: [
              {
                id: "si_seats",
                price: { id: "price_team" },
                quantity: stripeSeats,
              },
            ],
          },
        };
      },
    },
  } as unknown as Parameters<typeof reconcileTeamSeats>[0]["stripe"];
  const seatLogger = {
    warn: (message: string) => seatLogs.push({ level: "warn", message }),
    error: (message: string) => seatLogs.push({ level: "error", message }),
  };
  const reconcileSeats = async () =>
    (
      await reconcileTeamSeats({
        db,
        stripe: seatStripe,
        teamPriceId: "price_team",
        logger: seatLogger,
      })
    ).find((r) => r.organizationId === orgId);
  const storedSeats = async () =>
    (await db.query.subscription.findFirst({ where: { id: seatSub } }))?.seats;
  assert.deepEqual(await reconcileSeats(), {
    organizationId: orgId,
    stripeSubscriptionId: "sub_seats",
    members: 2,
    stripeQuantity: 7,
    storedSeats: 5,
    outcome: "repaired",
  });
  assert.deepEqual(seatUpdates, [
    {
      items: [{ id: "si_seats", quantity: 2 }],
      proration_behavior: "create_prorations",
    },
  ]);
  assert.equal(stripeSeats, 2, "Stripe follows membership");
  assert.equal(await storedSeats(), 2, "the stored row follows membership");
  assert.equal(seatLogs[0]?.level, "warn", "drift is logged");
  assert.equal((await reconcileSeats())?.outcome, "in_sync");
  assert.equal(seatUpdates.length, 1, "seats in sync need no update");
  // A stored row that alone drifted is fixed without calling Stripe.
  await db
    .update(subscription)
    .set({ seats: 9 })
    .where(eq(subscription.id, seatSub));
  assert.equal((await reconcileSeats())?.outcome, "repaired");
  assert.equal(seatUpdates.length, 1);
  assert.equal(await storedSeats(), 2);
  // A failed repair is logged, reported, and retried on the next run.
  stripeSeats = 4;
  failUpdate = true;
  seatLogs.length = 0;
  await assert.rejects(
    reconcileTeamSeats({
      db,
      stripe: seatStripe,
      teamPriceId: "price_team",
      logger: seatLogger,
    }),
    /stayed out of sync/,
  );
  assert.deepEqual(
    seatLogs.map((log) => log.level),
    ["warn", "error"],
  );
  failUpdate = false;
  assert.equal((await reconcileSeats())?.outcome, "repaired");
  assert.equal(stripeSeats, 2);
  // A subscription without the Team price is reported, never given a new item.
  await assert.rejects(
    reconcileTeamSeats({
      db,
      stripe: seatStripe,
      teamPriceId: "price_rotated",
      logger: seatLogger,
    }),
    /stayed out of sync/,
  );
  assert.equal(seatUpdates.length, 3);
  // Unpaid subscriptions have no access, so their seats are left alone.
  await db
    .update(subscription)
    .set({ status: "unpaid" })
    .where(eq(subscription.id, seatSub));
  stripeSeats = 4;
  assert.equal(await reconcileSeats(), undefined);
  assert.equal(stripeSeats, 4);

  // Only people who can fix a failed payment see its banner.
  assert.deepEqual(await paymentIssues(db, userId), [
    { organizationId: orgId, organizationName: "AI team", status: "unpaid" },
  ]);
  assert.deepEqual(await paymentIssues(db, teamId), []);

  // Settled runs older than 90 days go with their requests; unsettled ones stay.
  const now = new Date();
  const old = new Date(now.getTime() - 91 * 86_400_000);
  const oldSettled = await run("succeeded", undefined, { createdAt: old });
  await request(oldSettled, { status: "reported", createdAt: old });
  const oldUnreported = await run("succeeded", undefined, { createdAt: old });
  await request(oldUnreported, { status: "priced", createdAt: old });
  const oldRunning = await run("running", undefined, { createdAt: old });
  const recent = await run("succeeded");
  assert.equal(await deleteOldAiUsage(db, { now, batchSize: 1 }), 1);
  const kept = new Set(
    (
      await db
        .select({ id: aiRun.id })
        .from(aiRun)
        .where(
          inArray(aiRun.id, [oldSettled, oldUnreported, oldRunning, recent]),
        )
    ).map((row) => row.id),
  );
  assert.deepEqual(kept, new Set([oldUnreported, oldRunning, recent]));
  assert.equal(
    (
      await db
        .select({ id: aiRequest.id })
        .from(aiRequest)
        .where(eq(aiRequest.runId, oldSettled))
    ).length,
    0,
  );

  assert.equal(
    outbound.mock.calls.length,
    0,
    "all external calls use injected fixtures",
  );
  console.info(
    "AI billing passed: Pro/Team access, Free denial, successful/failed/aborted runs, log delays, Stripe retries, missing cost review, crash recovery, concurrent leases, spend caps, past_due access, payment banners, Team seat reconciliation, organization AI controls and the usage detail view.",
  );
} finally {
  setSystemTime();
  outbound.mockRestore();
  if (runIds.length) {
    await db.delete(aiRequest).where(inArray(aiRequest.runId, runIds));
    await db.delete(aiRun).where(inArray(aiRun.id, runIds));
  }
  if (subscriptionIds.length)
    await db
      .delete(subscription)
      .where(inArray(subscription.id, subscriptionIds));
  await db.delete(project).where(eq(project.organizationId, orgId));
  await db.delete(organization).where(eq(organization.id, orgId));
  await db.delete(user).where(inArray(user.id, [userId, freeId, teamId]));
  await db.$client.end();
}
