import type { Db } from "@texfolia/db";
import {
  aiMeterAttachment,
  aiOrganizationMember,
  aiOrganizationSettings,
  aiRequest,
  aiRun,
  aiSettings,
} from "@texfolia/db/schema";
import { and, eq, gt, inArray, lte, or, sql } from "drizzle-orm";
import type Stripe from "stripe";

import { modelNotAllowedMessage } from "#/lib/ai/schema";

import type { AiPayer } from "./entitlements";
import { markedUpCost } from "./prepaid-pricing";
import { reservePrepaidUsage, settlePrepaidUsage } from "./prepaid.server";
import { getStripeClient, isValidAiMeter } from "./stripe";
import { entitledStatuses } from "./subscription-status";
import { BillingError, markedUpNanos, nanoDollars } from "./usage";

/** The Stripe side of AI metering. The app's AI config satisfies it. */
export type MeteringConfig = {
  stripeKey: string;
  priceId: string;
  meterEventName: string;
};

/** The provider's cost for one request, in US dollars. */
type UsageCost = {
  model: string;
  cost?: number | null;
  tokensIn?: number;
  tokensOut?: number;
  /** The provider that served the request, as the Gateway names it. */
  provider?: string;
};

/**
 * Looks up a request's cost by the provider log ID that the run recorded.
 * The app binds this to the AI Gateway logs API. A missing cost means "not
 * priced yet", never free.
 */
export type RequestCost = (request: {
  logId: string;
  accountId: string;
  gatewayId: string;
}) => Promise<UsageCost>;

// A webhook drops an attachment as soon as Stripe changes the subscription, so
// this only bounds how long a missed webhook goes unnoticed.
const attachmentMs = 24 * 60 * 60_000;

/**
 * Makes sure the payer's subscription carries the AI usage price. Asks Stripe
 * only when that is not already known.
 */
export async function ensureAiSubscription({
  db,
  config,
  payer,
  stripe,
}: {
  db: Db;
  config: MeteringConfig;
  payer: AiPayer;
  stripe?: Pick<
    Stripe,
    "prices" | "subscriptions" | "subscriptionItems" | "billing"
  >;
}) {
  if (payer.prepaid) return;
  const attachment = {
    stripeCustomerId: payer.customerId,
    priceId: config.priceId,
    meterEventName: config.meterEventName,
  };
  const [known] = await db
    .select({ checkedAt: aiMeterAttachment.checkedAt })
    .from(aiMeterAttachment)
    .where(
      and(
        eq(aiMeterAttachment.stripeSubscriptionId, payer.subscriptionId),
        eq(aiMeterAttachment.stripeCustomerId, attachment.stripeCustomerId),
        eq(aiMeterAttachment.priceId, attachment.priceId),
        eq(aiMeterAttachment.meterEventName, attachment.meterEventName),
        gt(aiMeterAttachment.checkedAt, new Date(Date.now() - attachmentMs)),
      ),
    );
  if (known) return;
  const client = stripe ?? (await getStripeClient(config.stripeKey));
  // Recorded as of now: a change during the checks is newer than this.
  const checkedAt = new Date();
  const [price, subscription] = await Promise.all([
    client.prices.retrieve(config.priceId),
    client.subscriptions.retrieve(payer.subscriptionId),
  ]);
  const customerId =
    typeof subscription.customer === "string"
      ? subscription.customer
      : subscription.customer.id;
  if (
    customerId !== payer.customerId ||
    !(entitledStatuses as readonly string[]).includes(subscription.status)
  )
    throw new BillingError(
      "Your subscription changed. Refresh before using AI.",
      409,
    );
  if (
    price.currency !== "usd" ||
    Number(price.unit_amount_decimal) !== 0.0000001 ||
    price.recurring?.interval !== "month" ||
    price.recurring.interval_count !== 1 ||
    price.recurring.usage_type !== "metered" ||
    !price.recurring.meter
  )
    throw new BillingError(
      "AI billing is not configured correctly. Try again later.",
      503,
    );
  const meter = await client.billing.meters.retrieve(price.recurring.meter);
  if (!isValidAiMeter(meter, config.meterEventName))
    throw new BillingError("AI usage meter is not configured correctly.", 503);
  if (!subscription.items.data.some((item) => item.price.id === price.id))
    await client.subscriptionItems.create(
      {
        subscription: subscription.id,
        price: price.id,
        proration_behavior: "none",
      },
      { idempotencyKey: `ai-item-${subscription.id}-${price.id}` },
    );
  await db
    .insert(aiMeterAttachment)
    .values({
      stripeSubscriptionId: payer.subscriptionId,
      ...attachment,
      checkedAt,
    })
    .onConflictDoUpdate({
      target: aiMeterAttachment.stripeSubscriptionId,
      set: { ...attachment, checkedAt },
    });
}

/** Has the next AI run check the subscription with Stripe again. */
export async function forgetAiSubscription(db: Db, subscriptionId: string) {
  await db
    .delete(aiMeterAttachment)
    .where(eq(aiMeterAttachment.stripeSubscriptionId, subscriptionId));
}

/** The user's AI settings. Reads first and creates the defaults only on a miss. */
export async function getAiSettings(db: Db, userId: string) {
  const read = () =>
    db
      .select()
      .from(aiSettings)
      .where(eq(aiSettings.userId, userId))
      .then((rows) => rows[0]);
  const found = await read();
  if (found) return found;
  // A concurrent first request may insert the row between the two statements.
  const [inserted] = await db
    .insert(aiSettings)
    .values({ userId })
    .onConflictDoNothing()
    .returning();
  const settings = inserted ?? (await read());
  if (!settings) throw new Error("AI settings not found");
  return settings;
}

/** An organization's shared AI spend cap, created with its default on first use. */
export async function getOrganizationAiSettings(
  db: Db,
  organizationId: string,
) {
  const read = () =>
    db
      .select()
      .from(aiOrganizationSettings)
      .where(eq(aiOrganizationSettings.organizationId, organizationId))
      .then((rows) => rows[0]);
  const found = await read();
  if (found) return found;
  const [inserted] = await db
    .insert(aiOrganizationSettings)
    .values({ organizationId })
    .onConflictDoNothing()
    .returning();
  const settings = inserted ?? (await read());
  if (!settings) throw new Error("Organization AI settings not found");
  return settings;
}

/** One member's AI controls in an organization; defaults when unset. */
export async function getOrganizationAiMember(
  db: Pick<Db, "select">,
  organizationId: string,
  userId: string,
) {
  const [row] = await db
    .select({
      assistantEnabled: aiOrganizationMember.assistantEnabled,
      monthlyCapNanos: aiOrganizationMember.monthlyCapNanos,
    })
    .from(aiOrganizationMember)
    .where(
      and(
        eq(aiOrganizationMember.organizationId, organizationId),
        eq(aiOrganizationMember.userId, userId),
      ),
    );
  return row ?? { assistantEnabled: true, monthlyCapNanos: null };
}

export const assistantOffMessage =
  "Your organization has turned the AI agent off for you. Ask an organization owner or admin to turn it on.";

/** Whether an organization's model list lets members use a model. */
export function organizationAllowsModel(
  allowedModels: string[] | null,
  model: string,
) {
  return allowedModels === null || allowedModels.includes(model);
}

/**
 * How long after its run starts a request may still be reserved. Runs are
 * aborted after 10 minutes, and `reserveAiRequest` refuses older runs, so every
 * request starts within this window of its run.
 */
export const aiRunReservationWindowMs = 24 * 60 * 60 * 1000;

const monthStart = sql`date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'`;

// A request crossing midnight belongs to the month it started, rather than the
// run's month. The bound on runs filters nothing more, but lets the run indexes
// skip every run from earlier months instead of joining all of them.
const thisMonth = and(
  sql`${aiRequest.createdAt} >= ${monthStart}`,
  sql`${aiRun.createdAt} >= ${monthStart} - ${aiRunReservationWindowMs} * interval '1 millisecond'`,
);

/** This month's AI spend billed to one Stripe customer, across every user. */
export async function payerAiSpend(
  db: Db,
  customerIds: string[],
  referenceId?: string,
) {
  if (!customerIds.length && !referenceId) return { spent: 0, reserved: 0 };
  const [row] = await db
    .select({
      spent: sql<string>`coalesce(sum(${aiRequest.chargedNanos}), 0)`,
      reserved: sql<string>`coalesce(sum(case when ${aiRequest.chargedNanos} is null then ${aiRequest.reservedNanos} else 0 end), 0)`,
    })
    .from(aiRequest)
    .innerJoin(aiRun, eq(aiRun.id, aiRequest.runId))
    .where(and(aiPayerFilter(customerIds, referenceId), thisMonth));
  return {
    spent: Number(row?.spent ?? 0),
    reserved: Number(row?.reserved ?? 0),
  };
}

export function aiPayerFilter(customerIds: string[], referenceId?: string) {
  return or(
    customerIds.length
      ? inArray(aiRun.stripeCustomerId, customerIds)
      : sql`false`,
    referenceId ? eq(aiRun.billingReferenceId, referenceId) : undefined,
  );
}

export async function aiSpend(db: Db, userId: string) {
  const [row] = await db
    .select({
      spent: sql<string>`coalesce(sum(${aiRequest.chargedNanos}), 0)`,
      reserved: sql<string>`coalesce(sum(case when ${aiRequest.chargedNanos} is null then ${aiRequest.reservedNanos} else 0 end), 0)`,
      review: sql<boolean>`coalesce(bool_or(${aiRequest.status} = 'needs_review'), false)`,
      pending: sql<number>`count(*) filter (where ${aiRequest.status} in ('pending', 'priced'))::int`,
    })
    .from(aiRequest)
    .innerJoin(aiRun, eq(aiRun.id, aiRequest.runId))
    .where(and(eq(aiRun.userId, userId), thisMonth));
  return {
    spent: Number(row?.spent ?? 0),
    reserved: Number(row?.reserved ?? 0),
    needsReview: row?.review ?? false,
    pendingRequests: row?.pending ?? 0,
  };
}

export async function reserveAiRequest({
  db,
  runId,
  userId,
  payer,
  model,
  reservedNanos,
  reservedTokens,
}: {
  db: Db;
  runId: string;
  userId: string;
  payer: AiPayer;
  model: string;
  reservedNanos: number;
  reservedTokens?: number;
}) {
  const payerFilter = aiPayerFilter(
    payer.customerId ? [payer.customerId] : [],
    payer.prepaid?.scope.referenceId,
  );
  if (payer.organizationId)
    await getOrganizationAiSettings(db, payer.organizationId);
  return db.transaction(async (tx) => {
    // Always lock the user's row before the organization's, so concurrent
    // reservations cannot deadlock.
    const [settings] = await tx
      .select()
      .from(aiSettings)
      .where(eq(aiSettings.userId, userId))
      .for("update");
    if (!settings) throw new Error("AI settings not found");
    const id = crypto.randomUUID();
    if (payer.prepaid) {
      if (!reservedTokens) throw new Error("Missing AI token estimate");
      const { incrementalCost } = await reservePrepaidUsage(
        tx,
        payer.prepaid.scope,
        payer.prepaid.pricing,
        {
          id: `ai:${id}`,
          sourceId: id,
          meter: "ai",
          units: BigInt(reservedTokens),
          cost: BigInt(reservedNanos),
          holdMs: aiRunReservationWindowMs,
        },
      );
      reservedNanos = Number(incrementalCost > 0n ? incrementalCost : 0n);
    }
    const [usage] = await tx
      .select({
        total: sql<string>`coalesce(sum(coalesce(${aiRequest.chargedNanos}, ${aiRequest.reservedNanos})), 0)`,
      })
      .from(aiRequest)
      .innerJoin(aiRun, eq(aiRun.id, aiRequest.runId))
      .where(and(eq(aiRun.userId, userId), thisMonth));
    if (
      settings.monthlyCapNanos === 0 ||
      Number(usage?.total ?? 0) + reservedNanos > settings.monthlyCapNanos
    )
      throw new BillingError(
        "Your monthly AI spend cap has been reached, or there is not enough remaining for this request. Adjust the cap or choose a less expensive model.",
        402,
      );
    if (payer.organizationId) {
      // The organization's cap bounds every member's usage billed to it.
      const [organizationSettings] = await tx
        .select()
        .from(aiOrganizationSettings)
        .where(eq(aiOrganizationSettings.organizationId, payer.organizationId))
        .for("update");
      if (!organizationSettings)
        throw new Error("Organization AI settings not found");
      // Checked again for every request, so a change stops a run in progress.
      const memberSettings = await getOrganizationAiMember(
        tx,
        payer.organizationId,
        userId,
      );
      if (!memberSettings.assistantEnabled)
        throw new BillingError(assistantOffMessage, 403);
      if (!organizationAllowsModel(organizationSettings.allowedModels, model))
        throw new BillingError(modelNotAllowedMessage(model), 403);
      if (memberSettings.monthlyCapNanos !== null) {
        const [memberUsage] = await tx
          .select({
            total: sql<string>`coalesce(sum(coalesce(${aiRequest.chargedNanos}, ${aiRequest.reservedNanos})), 0)`,
          })
          .from(aiRequest)
          .innerJoin(aiRun, eq(aiRun.id, aiRequest.runId))
          .where(and(payerFilter, eq(aiRun.userId, userId), thisMonth));
        if (
          memberSettings.monthlyCapNanos === 0 ||
          Number(memberUsage?.total ?? 0) + reservedNanos >
            memberSettings.monthlyCapNanos
        )
          throw new BillingError(
            "You have reached the monthly AI spend cap your organization set for you, or there is not enough remaining for this request. Ask an organization owner or admin to raise it, or choose a less expensive model.",
            402,
          );
      }
      const [payerUsage] = await tx
        .select({
          total: sql<string>`coalesce(sum(coalesce(${aiRequest.chargedNanos}, ${aiRequest.reservedNanos})), 0)`,
        })
        .from(aiRequest)
        .innerJoin(aiRun, eq(aiRun.id, aiRequest.runId))
        .where(and(payerFilter, thisMonth));
      if (
        organizationSettings.monthlyCapNanos === 0 ||
        Number(payerUsage?.total ?? 0) + reservedNanos >
          organizationSettings.monthlyCapNanos
      )
        throw new BillingError(
          "Your organization's monthly AI spend cap has been reached. Ask an organization owner or admin to raise it.",
          402,
        );
    }
    const [run] = await tx
      .select({
        stripeCustomerId: aiRun.stripeCustomerId,
        billingReferenceId: aiRun.billingReferenceId,
        current: sql<boolean>`${aiRun.createdAt} > now() - ${aiRunReservationWindowMs} * interval '1 millisecond'`,
      })
      .from(aiRun)
      .where(and(eq(aiRun.id, runId), eq(aiRun.userId, userId)));
    if (
      !run ||
      (payer.prepaid
        ? run.billingReferenceId !== payer.prepaid.scope.referenceId
        : run.stripeCustomerId !== payer.customerId ||
          run.billingReferenceId !== null)
    )
      throw new BillingError("Your access changed. Refresh the project.", 409);
    // The monthly totals rely on this window.
    if (!run.current)
      throw new BillingError(
        "This response expired. Send the message again.",
        409,
      );
    const [request] = await tx
      .insert(aiRequest)
      .values({ id, runId, model, reservedNanos })
      .returning();
    if (!request) throw new Error("Could not reserve AI usage");
    return request;
  });
}

export type MeterReporter = (event: {
  identifier: string;
  event_name: string;
  timestamp: number;
  payload: { stripe_customer_id: string; value: string };
}) => Promise<unknown>;

class MeteringReviewRequired extends Error {}

export async function reconcileAiUsage({
  db,
  config,
  requestCost,
  runId,
  userId,
  report,
}: {
  db: Db;
  config: MeteringConfig;
  requestCost: RequestCost;
  runId?: string;
  userId?: string;
  report?: MeterReporter;
}) {
  const send: MeterReporter =
    report ??
    (async (event) =>
      (await getStripeClient(config.stripeKey)).billing.meterEvents.create(
        event,
        {
          idempotencyKey: event.identifier,
        },
      ));
  // A dead Worker may never reach its terminal hook. Its durable requests still settle.
  await db
    .update(aiRun)
    .set({ status: "aborted", finishedAt: new Date() })
    .where(
      and(
        eq(aiRun.status, "running"),
        sql`${aiRun.createdAt} < now() - interval '10 minutes'`,
      ),
    );
  const rows = await db
    .select({ request: aiRequest, run: aiRun })
    .from(aiRequest)
    .innerJoin(aiRun, eq(aiRun.id, aiRequest.runId))
    .where(
      and(
        inArray(aiRequest.status, ["pending", "priced"]),
        sql`${aiRun.status} <> 'running'`,
        lte(aiRequest.nextAttemptAt, sql`now()`),
        runId ? eq(aiRun.id, runId) : undefined,
        userId ? eq(aiRun.userId, userId) : undefined,
      ),
    )
    .orderBy(aiRequest.nextAttemptAt)
    .limit(50);
  let retryAfterSeconds: number | null = rows.length === 50 ? 0 : null;
  for (const row of rows) {
    // Claim a short lease; never hold a database transaction across provider calls.
    const current = await db.transaction(async (tx) => {
      const [current] = await tx
        .select()
        .from(aiRequest)
        .where(
          and(
            eq(aiRequest.id, row.request.id),
            inArray(aiRequest.status, ["pending", "priced"]),
            lte(aiRequest.nextAttemptAt, sql`now()`),
          ),
        )
        .for("update");
      if (!current) return null;
      await tx
        .update(aiRequest)
        .set({ nextAttemptAt: sql`now() + interval '2 minutes'` })
        .where(eq(aiRequest.id, current.id));
      return current;
    });
    if (!current) continue;
    const attempts = current.attempts + 1;
    try {
      let charged = current.chargedNanos;
      if (charged === null) {
        if (!current.logId)
          throw new Error(
            "Gateway response did not provide a log ID; reconcile by request metadata",
          );
        const log = await requestCost({
          logId: current.logId,
          accountId: row.run.accountId,
          gatewayId: row.run.gatewayId,
        });
        if (log.cost == null) throw new Error("Gateway log has no cost yet");
        const base = Math.ceil(log.cost * nanoDollars);
        if (row.run.billingReferenceId) {
          const { prepaidMarkupBps, routingFeeBps } = row.run;
          if (prepaidMarkupBps === null || routingFeeBps === null)
            throw new Error("Missing prepaid AI price");
          const inputTokens = log.tokensIn ?? current.inputTokens;
          const outputTokens = log.tokensOut ?? current.outputTokens;
          if (
            base > 0 &&
            (inputTokens === null ||
              outputTokens === null ||
              inputTokens + outputTokens === 0)
          )
            throw new Error("Gateway log has no billable token counts yet");
          const routed = markedUpCost(BigInt(base), 10_000 + routingFeeBps);
          await db.transaction(async (tx) => {
            const debit = await settlePrepaidUsage(
              tx,
              `ai:${current.id}`,
              BigInt((inputTokens ?? 0) + (outputTokens ?? 0)),
              markedUpCost(routed, prepaidMarkupBps),
              {
                model: log.model,
                provider: log.provider ?? null,
                logId: current.logId,
                inputTokens,
                outputTokens,
                cacheReadTokens: current.cachedInputTokens,
                cacheWriteTokens: current.cacheWriteInputTokens,
                routedCostNanos: String(routed),
                routingFeeBps,
                markupBps: prepaidMarkupBps,
              },
            );
            await tx
              .update(aiRequest)
              .set({
                status: "reported",
                model: log.model,
                provider: log.provider,
                inputTokens,
                outputTokens,
                baseCostNanos: Number(routed),
                chargedNanos: Number(debit),
                reportedAt: new Date(),
                attempts,
                error: null,
              })
              .where(eq(aiRequest.id, current.id));
          });
          continue;
        }
        charged = markedUpNanos(base, row.run.markupPercent);
        await db
          .update(aiRequest)
          .set({
            status: "priced",
            model: log.model,
            baseCostNanos: base,
            chargedNanos: charged,
            inputTokens: log.tokensIn,
            outputTokens: log.tokensOut,
            provider: log.provider,
          })
          .where(eq(aiRequest.id, current.id));
      }
      // Zero is an actual cost; missing cost is never treated as free.
      if (charged > 0) {
        if (!row.run.stripeCustomerId)
          throw new MeteringReviewRequired("Missing Stripe customer");
        // Stripe deduplicates identifiers and idempotency keys for a limited window.
        if (
          current.reportStartedAt &&
          Date.now() - current.reportStartedAt.getTime() > 23 * 3600_000
        )
          throw new MeteringReviewRequired(
            "Uncertain Stripe delivery is older than 23 hours; verify Stripe before replaying",
          );
        await db
          .update(aiRequest)
          .set({ reportStartedAt: current.reportStartedAt ?? new Date() })
          .where(eq(aiRequest.id, current.id));
        await send({
          identifier: `texfolia-ai-${current.id}`,
          event_name: row.run.meterEventName,
          timestamp: Math.floor(current.createdAt.getTime() / 1000),
          payload: {
            stripe_customer_id: row.run.stripeCustomerId,
            value: String(charged),
          },
        });
      }
      await db
        .update(aiRequest)
        .set({
          status: "reported",
          reportedAt: new Date(),
          error: null,
          attempts,
        })
        .where(eq(aiRequest.id, current.id));
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "AI metering failed";
      const needsReview =
        attempts >= 12 || error instanceof MeteringReviewRequired;
      const delaySeconds = Math.min(3600, 30 * 2 ** attempts);
      await db
        .update(aiRequest)
        .set({
          attempts,
          error: message,
          ...(needsReview ? { status: "needs_review" } : {}),
          nextAttemptAt: sql`now() + ${delaySeconds} * interval '1 second'`,
        })
        .where(eq(aiRequest.id, current.id));
      if (!needsReview)
        retryAfterSeconds =
          retryAfterSeconds === null
            ? delaySeconds
            : Math.min(retryAfterSeconds, delaySeconds);
      console.error({
        event: "ai_metering_retry",
        requestId: current.id,
        runId: row.run.id,
        attempts,
        needsReview,
        error: message,
      });
    }
  }
  return { retryAfterSeconds };
}

/**
 * Adds one response's token usage to its run, and the prompt-cache counts the
 * provider reported to the request that produced it.
 */
export async function recordRunUsage(
  db: Db,
  {
    runId,
    requestId,
    usage,
  }: {
    runId: string;
    requestId: string | undefined;
    usage: {
      promptTokens: number;
      completionTokens: number;
      promptTokensDetails?: {
        cachedTokens?: number;
        cacheWriteTokens?: number;
      };
    };
  },
) {
  await db
    .update(aiRun)
    .set({
      inputTokens: sql`${aiRun.inputTokens} + ${usage.promptTokens}`,
      outputTokens: sql`${aiRun.outputTokens} + ${usage.completionTokens}`,
    })
    .where(eq(aiRun.id, runId));
  if (requestId)
    await db
      .update(aiRequest)
      .set({
        inputTokens: usage.promptTokens,
        outputTokens: usage.completionTokens,
        cachedInputTokens: usage.promptTokensDetails?.cachedTokens ?? 0,
        cacheWriteInputTokens: usage.promptTokensDetails?.cacheWriteTokens ?? 0,
      })
      .where(eq(aiRequest.id, requestId));
}

/** How long the usage page keeps each run and request. */
export const aiUsageRetentionDays = 90;

/**
 * Deletes runs older than the retention period with their requests, in
 * batches. Runs still running, or with a request not yet reported to Stripe
 * or waiting for review, are kept until they settle.
 */
export async function deleteOldAiUsage(
  db: Db,
  { now = new Date(), batchSize = 1000, maxBatches = 20 } = {},
) {
  const cutoff = new Date(now.getTime() - aiUsageRetentionDays * 86_400_000);
  let deleted = 0;
  for (let batch = 0; batch < maxBatches; batch++) {
    const result = await db.execute(sql`
      with doomed as (
        select ${aiRun.id} as id from ${aiRun}
        where ${aiRun.status} in ('succeeded', 'failed', 'aborted')
          and ${aiRun.createdAt} < ${cutoff}
          and not exists (
            select 1 from ${aiRequest}
            where ${aiRequest.runId} = ${aiRun.id}
              and ${aiRequest.status} in ('pending', 'priced', 'needs_review')
          )
        order by ${aiRun.createdAt}
        limit ${batchSize}
        for update skip locked
      ), requests as (
        delete from ${aiRequest} where ${aiRequest.runId} in (select id from doomed)
      )
      delete from ${aiRun} where ${aiRun.id} in (select id from doomed)
    `);
    const count = result.rowCount ?? 0;
    deleted += count;
    if (count < batchSize) break;
  }
  return deleted;
}
