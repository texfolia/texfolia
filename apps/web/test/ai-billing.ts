import { setSystemTime, spyOn } from "bun:test";
import assert from "node:assert/strict";

import { eq, inArray, sql } from "drizzle-orm";

import {
  aiThread,
  aiTurn,
  creditEntry,
  member,
  organization,
  project,
  subscription,
  user,
} from "~/db/schema";
import {
  type AiConfig,
  type AiFetch,
  gatewayRequestCost,
} from "~/features/ai/gateway.server";
import {
  saveOrganizationAiChatTitles,
  saveOrganizationAiMember,
  saveOrganizationAiModels,
  setOrganizationAiCap,
} from "~/features/billing/ai-controls";
import { aiEntitlement, compilePlan } from "~/features/billing/entitlements";
import {
  aiSpend,
  getAiSettings,
  getOrganizationAiSettings,
  organizationAllowsModel,
  reconcileAiUsage,
  recordRequestUsage,
  reserveAiRequest,
  saveAiPreferences,
} from "~/features/billing/metering";
import {
  billingOverview,
  paymentIssues,
  saveOrganizationAiCap,
} from "~/features/billing/overview";
import { plans } from "~/features/billing/plans";
import {
  billingPeriod,
  type BillingScope,
} from "~/features/billing/prepaid.server";
import { reconcileTeamSeats } from "~/features/billing/seats";
import { BillingError, nanoDollars } from "~/features/billing/usage";
import { formatUsageRunsCsv } from "~/features/billing/usage-analytics";
import { getUsageDashboard } from "~/features/billing/usage-analytics.server";
import {
  exportUsageRuns,
  getUsageRunRequests,
  getUsageRuns,
} from "~/features/billing/usage-runs.server";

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
const subscriptionIds: string[] = [];
const config: AiConfig = {
  accountId: "a".repeat(32),
  gatewayId: "test",
  apiToken: "test-only",
};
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
// Turns need a chat; the fixture's own runs go in this one.
const fixtureProject = crypto.randomUUID();
let fixtureThread = "";
const positions = new Map<string, number>();
/** A turn of a chat, as the agent runtime leaves it. */
async function run(
  status: "running" | "succeeded" | "failed" | "aborted" = "succeeded",
  fields: { threadId?: string; userId?: string; createdAt?: Date } = {},
) {
  const threadId = fields.threadId ?? fixtureThread;
  const position = positions.get(threadId) ?? 0;
  positions.set(threadId, position + 1);
  const [turn] = await db
    .insert(aiTurn)
    .values({
      threadId,
      position,
      userId: fields.userId ?? userId,
      clientRunId: crypto.randomUUID(),
      model: "@cf/test/model",
      prompt: { id: crypto.randomUUID(), role: "user", parts: [] },
      status,
      createdAt: fields.createdAt,
      finishedAt: status === "running" ? null : new Date(),
    })
    .returning({ id: aiTurn.id });
  assert(turn);
  return turn.id;
}
type Details = {
  logId?: string;
  attempts?: number;
  retryAt?: string;
  [key: string]: unknown;
};
/** A gateway request holding $1, as `reserveAiRequest` leaves one. */
async function request(
  turnId: string,
  options: {
    accountId?: string;
    userId?: string;
    projectId?: string;
    createdAt?: Date;
    details?: Details;
  } = {},
) {
  const id = `ai:${crypto.randomUUID()}`;
  await db.insert(creditEntry).values({
    id,
    accountId: options.accountId ?? userId,
    kind: "usage",
    state: "pending",
    amountNanos: BigInt(-nanoDollars),
    meter: "ai",
    units: 1n,
    includedUnits: 0n,
    quotedNanos: BigInt(nanoDollars),
    periodStart: new Date(),
    holdUntil: new Date(Date.now() + 86_400_000),
    userId: options.userId ?? userId,
    projectId: options.projectId ?? fixtureProject,
    turnId,
    createdAt: options.createdAt,
    details: {
      model: "@cf/test/model",
      logId: crypto.randomUUID(),
      ...options.details,
    },
  });
  return { id };
}
async function retry(id: string) {
  await db
    .update(creditEntry)
    .set({
      details: sql`${creditEntry.details} || '{"retryAt": "1970-01-01T00:00:00Z"}'::jsonb`,
    })
    .where(eq(creditEntry.id, id));
}
async function row(id: string) {
  const [found] = await db
    .select()
    .from(creditEntry)
    .where(eq(creditEntry.id, id));
  assert(found);
  const details: Details = found.details ?? {};
  return {
    ...found,
    details,
    charged: found.state === "settled" ? -found.amountNanos : null,
  };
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
  await db
    .insert(project)
    .values({ id: fixtureProject, ownerId: userId, name: "AI fixture" });
  const [thread] = await db
    .insert(aiThread)
    .values({ userId, projectId: fixtureProject })
    .returning({ id: aiThread.id });
  assert(thread);
  fixtureThread = thread.id;
  // Everyone may use AI; without a paid plan it draws on their own prepaid credit.
  const personalPayer = (id: string) => ({
    customerId: null,
    subscriptionId: null,
    organizationId: null,
    prepaid: { scope: { referenceId: id, organization: false } },
  });
  assert.deepEqual(
    await aiEntitlement(db, freeId, null),
    personalPayer(freeId),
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
    prepaid: { scope: { referenceId: userId, organization: false } },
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
    prepaid: { scope: { referenceId: orgId, organization: true } },
  });
  // The organization pays only in its own projects, never as a fallback.
  assert.deepEqual(
    await aiEntitlement(db, teamId, null),
    personalPayer(teamId),
  );
  assert.deepEqual(
    await aiEntitlement(db, teamId, crypto.randomUUID()),
    personalPayer(teamId),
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
  assert.deepEqual(
    await aiEntitlement(db, teamId, orgId),
    personalPayer(teamId),
  );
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
      assert.deepEqual(
        await aiEntitlement(db, teamId, orgId),
        personalPayer(teamId),
        `${status} does not bill the organization`,
      );
      assert.equal(await compilePlan(db, teamId), "free", `${status} is free`);
    }
  }
  await db
    .update(subscription)
    .set({ status: "active" })
    .where(eq(subscription.id, teamSub));
  await db.delete(member).where(eq(member.userId, teamId));
  assert.deepEqual(
    await aiEntitlement(db, teamId, orgId),
    personalPayer(teamId),
  );
  assert.equal(
    (await getAiSettings(db, userId)).monthlyCapNanos,
    20 * nanoDollars,
  );
  for (const outcome of ["succeeded", "failed", "aborted"] as const) {
    const id = await run(outcome);
    const first = await request(id);
    const second = await request(id);
    await reconcileAiUsage({ db, turnId: id, requestCost });
    for (const saved of [await row(first.id), await row(second.id)]) {
      assert.equal(saved.state, "settled", `${outcome} usage settles`);
      assert.equal(saved.details.costNanos, 10_000_000);
      assert.equal(saved.charged, 12_000_000n, "cost times the markup");
      assert.equal(saved.details.inputTokens, 100);
    }
    const calls = logCalls;
    await reconcileAiUsage({ db, turnId: id, requestCost });
    assert.equal(logCalls, calls, "settled requests are not priced again");
    assert.equal((await row(first.id)).charged, 12_000_000n);
  }
  const active = await run("running");
  const activeRequest = await request(active);
  await reconcileAiUsage({ db, turnId: active, requestCost });
  assert.equal(
    (await row(activeRequest.id)).details.attempts,
    undefined,
    "running usage waits for the turn to finish",
  );
  await db
    .update(aiTurn)
    .set({ createdAt: new Date(Date.now() - 11 * 60_000) })
    .where(eq(aiTurn.id, active));
  await reconcileAiUsage({ db, turnId: active, requestCost });
  assert.equal(
    (await row(activeRequest.id)).state,
    "settled",
    "crashed workers are reconciled",
  );

  const missing = await run("aborted");
  const missingRequest = await request(missing);
  missingCost = true;
  await reconcileAiUsage({ db, turnId: missing, requestCost });
  const unpricedYet = await row(missingRequest.id);
  assert.equal(unpricedYet.state, "pending", "missing costs are never guessed");
  assert.equal(unpricedYet.amountNanos, BigInt(-nanoDollars), "the hold stays");
  missingCost = false;
  await retry(missingRequest.id);
  await reconcileAiUsage({ db, turnId: missing, requestCost });
  assert.equal(
    (await row(missingRequest.id)).state,
    "settled",
    "a delayed log eventually bills",
  );
  const unpriced = await run("failed");
  const unpricedRequest = await request(unpriced, {
    details: { attempts: 11 },
  });
  missingCost = true;
  await reconcileAiUsage({ db, turnId: unpriced, requestCost });
  assert.equal((await row(unpricedRequest.id)).state, "review");
  const lost = await run("aborted");
  const lostRequest = await request(lost, { details: { attempts: 11 } });
  await db
    .update(creditEntry)
    .set({ details: sql`${creditEntry.details} - 'logId'` })
    .where(eq(creditEntry.id, lostRequest.id));
  await reconcileAiUsage({ db, turnId: lost, requestCost });
  assert.equal(
    (await row(lostRequest.id)).state,
    "review",
    "a response that never named its log goes to review",
  );
  const scheduled = await run();
  const scheduledRequest = await request(scheduled, {
    details: { retryAt: new Date(Date.now() + 10 * 60_000).toISOString() },
  });
  setSystemTime(Date.now() + 3600_000);
  try {
    await reconcileAiUsage({ db, turnId: scheduled, requestCost });
  } finally {
    setSystemTime();
  }
  assert.equal(
    (await row(scheduledRequest.id)).details.attempts,
    undefined,
    "an application clock ahead of Postgres must not bypass retry backoff",
  );
  assert(
    (await aiSpend(db, userId)).reserved >= 2 * nanoDollars,
    "unresolved provider calls keep their reservation",
  );

  const parallelRun = await run();
  const parallel = await request(parallelRun);
  missingCost = false;
  const callsBefore = logCalls;
  await Promise.all([
    reconcileAiUsage({ db, turnId: parallelRun, requestCost }),
    reconcileAiUsage({ db, turnId: parallelRun, requestCost }),
  ]);
  assert.equal(
    logCalls,
    callsBefore + 1,
    "concurrent reconcilers claim one lease",
  );
  assert.equal((await row(parallel.id)).charged, 12_000_000n);
  const zeroRun = await run();
  const zero = await request(zeroRun);
  const zeroLog = (await row(zero.id)).details.logId;
  const zeroFetcher: AiFetch = async () =>
    Response.json({
      success: true,
      result: {
        id: zeroLog,
        model: "@cf/test/model",
        cost: 0,
        tokens_in: 0,
        tokens_out: 0,
      },
    });
  await reconcileAiUsage({
    db,
    turnId: zeroRun,
    requestCost: gatewayRequestCost(config, zeroFetcher),
  });
  assert.equal((await row(zero.id)).state, "settled");
  assert.equal(
    (await row(zero.id)).charged,
    0n,
    "genuine zero-cost usage is recorded as free",
  );
  const userScope = { referenceId: userId, organization: false };
  const orgScope = { referenceId: orgId, organization: true };
  // Give each payer credit and use up its AI allowance, so every reservation
  // below is overage priced at its full cost.
  async function prepay(scope: BillingScope) {
    await db.insert(creditEntry).values({
      id: `top_up:${crypto.randomUUID()}`,
      accountId: scope.referenceId,
      kind: "top_up",
      amountNanos: BigInt(100_000 * nanoDollars),
    });
    const period = await billingPeriod(db, scope, new Date());
    const tokens = BigInt(plans[period.plan].limits.included.aiTokens);
    await db.insert(creditEntry).values({
      id: `ai:${crypto.randomUUID()}`,
      accountId: scope.referenceId,
      kind: "usage",
      meter: "ai",
      periodStart: period.start,
      includedUnits: tokens,
      quotedNanos: 0n,
      units: tokens,
    });
  }
  await prepay(userScope);
  await prepay(orgScope);
  await prepay({ referenceId: teamId, organization: false });
  const proPayer = {
    customerId: "cus_pro",
    subscriptionId: "sub_pro",
    organizationId: null,
    prepaid: { scope: userScope },
  };
  const budget = await run("running");
  await saveAiPreferences(db, userId, {
    monthlyCapNanos:
      (await aiSpend(db, userId)).spent +
      (await aiSpend(db, userId)).reserved +
      10 * nanoDollars,
  });
  const reservations = await Promise.allSettled(
    [1, 2].map(() =>
      reserveAiRequest({
        db,
        reservedTokens: 1,
        turnId: budget,
        projectId: fixtureProject,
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
  // Monthly totals skip runs that started more than a day before the month,
  // which only holds while no run reserves for longer than that.
  const stale = await run("running", {
    createdAt: new Date(Date.now() - 25 * 60 * 60_000),
  });
  await assert.rejects(
    reserveAiRequest({
      db,
      reservedTokens: 1,
      turnId: stale,
      projectId: fixtureProject,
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
    prepaid: { scope: orgScope },
  };
  assert.equal(
    (await getOrganizationAiSettings(db, orgId)).monthlyCapNanos,
    100 * nanoDollars,
  );
  await setOrganizationAiCap(db, orgId, 5 * nanoDollars);
  await saveAiPreferences(db, userId, {
    monthlyCapNanos: 10_000 * nanoDollars,
  });
  const orgRun = await run("running");
  await reserveAiRequest({
    db,
    reservedTokens: 1,
    turnId: orgRun,
    projectId: fixtureProject,
    userId,
    payer: orgPayer,
    model: "@cf/test/model",
    reservedNanos: 4 * nanoDollars,
  });
  await assert.rejects(
    reserveAiRequest({
      db,
      reservedTokens: 1,
      turnId: orgRun,
      projectId: fixtureProject,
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
    reservedTokens: 1,
    turnId: orgRun,
    projectId: fixtureProject,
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
  const teamRun = await run("running", {
    userId: teamId,
    threadId: privateChat.id,
  });
  const reserveFor = (nanos: number, model = "@cf/test/model") =>
    reserveAiRequest({
      db,
      reservedTokens: 1,
      turnId: teamRun,
      projectId: orgProject,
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
    reservedTokens: 1,
    turnId: budget,
    projectId: fixtureProject,
    userId,
    payer: proPayer,
    model: "@cf/test/model",
    reservedNanos: 1,
  });
  await controlsFor(userId, teamId, true, null);

  // Pricing records the provider; the stream records the cache counts the
  // provider reported. Nothing derived is stored.
  await recordRequestUsage(db, {
    requestId: capped.id,
    usage: {
      promptTokens: 1200,
      completionTokens: 80,
      promptTokensDetails: { cachedTokens: 1000, cacheWriteTokens: 100 },
    },
  });
  await db
    .update(creditEntry)
    .set({
      details: sql`${creditEntry.details} || jsonb_build_object('logId', gen_random_uuid()::text)`,
    })
    .where(eq(creditEntry.turnId, teamRun));
  await db
    .update(aiTurn)
    .set({ status: "succeeded" })
    .where(eq(aiTurn.id, teamRun));
  await reconcileAiUsage({ db, turnId: teamRun, requestCost });
  const priced = await row(capped.id);
  assert.equal(priced.details.provider, "workers-ai");
  assert.equal(priced.details.cachedInputTokens, 1000);
  assert.equal(priced.details.cacheWriteInputTokens, 100);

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

  for (let index = 0; index < 3; index++) {
    const createdAt = new Date(Date.now() - (index + 1) * 1000);
    await request(
      await run("succeeded", {
        userId: teamId,
        threadId: sharedChat.id,
        createdAt,
      }),
      { accountId: orgId, userId: teamId, projectId: orgProject, createdAt },
    );
  }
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

  assert.equal(
    outbound.mock.calls.length,
    0,
    "all external calls use injected fixtures",
  );
  console.info(
    "AI billing passed: Pro/Team and Free access, ledger settlement of successful/failed/aborted turns, log delays, missing cost review, crash recovery, concurrent leases, spend caps, past_due access, payment banners, Team seat reconciliation, organization AI controls and the usage detail view.",
  );
} finally {
  setSystemTime();
  outbound.mockRestore();
  await db
    .delete(creditEntry)
    .where(inArray(creditEntry.accountId, [userId, freeId, teamId, orgId]));
  if (subscriptionIds.length)
    await db
      .delete(subscription)
      .where(inArray(subscription.id, subscriptionIds));
  await db.delete(project).where(eq(project.organizationId, orgId));
  await db.delete(project).where(eq(project.id, fixtureProject));
  await db.delete(organization).where(eq(organization.id, orgId));
  await db.delete(user).where(inArray(user.id, [userId, freeId, teamId]));
  await db.$client.end();
}
