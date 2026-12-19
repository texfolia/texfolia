import { and, eq, sql } from "drizzle-orm";

import type { Db } from "~/db";
import { aiTurn, creditEntry, member, organization, user } from "~/db/schema";
import { modelNotAllowedMessage } from "~/lib/agent/schema";
import { parseAccountSettings } from "~/lib/auth/account-settings";
import { aiMarkup } from "~/lib/billing/plans";
import { aiPrice } from "~/lib/billing/prepaid-pricing";
import { BillingError, nanoDollars } from "~/lib/billing/usage";

import type { AiPayer } from "./entitlements";
import {
  lockAccount,
  reservePrepaidUsage,
  settlePrepaidUsage,
} from "./prepaid.server";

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
export type RequestCost = (request: { logId: string }) => Promise<UsageCost>;

/** Default monthly AI spend caps, in nano-dollars. */
export const defaultUserAiCapNanos = 20 * nanoDollars;
export const defaultOrganizationAiCapNanos = 100 * nanoDollars;

/** The user's AI settings. */
export async function getAiSettings(db: Pick<Db, "select">, userId: string) {
  const [row] = await db
    .select({ settings: user.settings })
    .from(user)
    .where(eq(user.id, userId));
  const settings = parseAccountSettings(row?.settings);
  return {
    defaultModel: settings.aiModel,
    monthlyCapNanos: settings.aiCapNanos ?? defaultUserAiCapNanos,
  };
}

/** An organization's AI controls. */
export async function getOrganizationAiSettings(
  db: Pick<Db, "select">,
  organizationId: string,
) {
  const [row] = await db
    .select({ settings: organization.settings })
    .from(organization)
    .where(eq(organization.id, organizationId));
  const settings = parseAccountSettings(row?.settings);
  return {
    monthlyCapNanos: settings.aiCapNanos ?? defaultOrganizationAiCapNanos,
    allowedModels: settings.aiAllowedModels,
    privateChatTitlesVisible: settings.aiChatTitlesVisible,
  };
}

/** One member's AI controls in an organization; defaults when unset. */
export async function getOrganizationAiMember(
  db: Pick<Db, "select">,
  organizationId: string,
  userId: string,
) {
  const [row] = await db
    .select({ settings: member.settings })
    .from(member)
    .where(
      and(eq(member.organizationId, organizationId), eq(member.userId, userId)),
    );
  const settings = parseAccountSettings(row?.settings);
  return {
    agentEnabled: settings.aiEnabled,
    monthlyCapNanos: settings.aiCapNanos,
  };
}

export const agentOffMessage =
  "Your organization has turned the AI agent off for you. Ask an organization owner or admin to turn it on.";

/** Whether an organization's model list lets members use a model. */
export function organizationAllowsModel(
  allowedModels: string[] | null,
  model: string,
) {
  return allowedModels === null || allowedModels.includes(model);
}

/**
 * How long after its turn starts a request may still be reserved. Turns are
 * aborted after 10 minutes, and `reserveAiRequest` refuses older ones.
 */
export const aiRunReservationWindowMs = 24 * 60 * 60 * 1000;

const monthStart = sql`date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'`;

/** AI usage this month: settled charges, and credit pending requests hold. */
export const thisMonthsAi = and(
  eq(creditEntry.kind, "usage"),
  eq(creditEntry.meter, "ai"),
  sql`${creditEntry.createdAt} >= ${monthStart}`,
);

const spendColumns = {
  spent: sql<string>`coalesce(sum(-${creditEntry.amountNanos}) filter (where ${creditEntry.state} = 'settled'), 0)`,
  reserved: sql<string>`coalesce(sum(-${creditEntry.amountNanos}) filter (where ${creditEntry.state} in ('pending', 'review')), 0)`,
};
const committed = sql<string>`coalesce(sum(-${creditEntry.amountNanos}) filter (where ${creditEntry.state} <> 'failed'), 0)`;

/** This month's AI spend billed to one account, across every user. */
export async function payerAiSpend(db: Pick<Db, "select">, accountId: string) {
  const [row] = await db
    .select(spendColumns)
    .from(creditEntry)
    .where(and(eq(creditEntry.accountId, accountId), thisMonthsAi));
  return {
    spent: Number(row?.spent ?? 0),
    reserved: Number(row?.reserved ?? 0),
  };
}

/** This month's AI spend by one user, whoever paid. */
export async function aiSpend(db: Pick<Db, "select">, userId: string) {
  const [row] = await db
    .select({
      ...spendColumns,
      review: sql<boolean>`coalesce(bool_or(${creditEntry.state} = 'review'), false)`,
      pending: sql<number>`count(*) filter (where ${creditEntry.state} = 'pending')::int`,
    })
    .from(creditEntry)
    .where(and(eq(creditEntry.userId, userId), thisMonthsAi));
  return {
    spent: Number(row?.spent ?? 0),
    reserved: Number(row?.reserved ?? 0),
    needsReview: row?.review ?? false,
    pendingRequests: row?.pending ?? 0,
  };
}

/**
 * Holds credit for one gateway request of a turn (or a one-shot run, whose
 * `turnId` names no turn), after checking every cap that applies. Locks the
 * user, then the payer, so concurrent requests cannot both pass a cap.
 */
export async function reserveAiRequest({
  db,
  turnId,
  userId,
  projectId,
  payer,
  model,
  reservedNanos,
  reservedTokens,
}: {
  db: Db;
  turnId: string;
  userId: string;
  projectId: string;
  payer: AiPayer;
  model: string;
  reservedNanos: number;
  reservedTokens?: number;
}) {
  if (!reservedTokens) throw new Error("Missing AI token estimate");
  return db.transaction(async (tx) => {
    await lockAccount(tx, userId);
    const [turn] = await tx
      .select({
        current: sql<boolean>`${aiTurn.createdAt} > now() - ${aiRunReservationWindowMs} * interval '1 millisecond'`,
      })
      .from(aiTurn)
      .where(eq(aiTurn.id, turnId));
    // The monthly totals rely on this window.
    if (turn && !turn.current)
      throw new BillingError(
        "This response expired. Send the message again.",
        409,
      );
    const id = `ai:${crypto.randomUUID()}`;
    await reservePrepaidUsage(tx, payer.prepaid.scope, {
      id,
      meter: "ai",
      units: BigInt(reservedTokens),
      cost: BigInt(reservedNanos),
      holdMs: aiRunReservationWindowMs,
      userId,
      projectId,
      turnId,
      details: { model },
    });
    const used = async (...filters: Parameters<typeof and>) => {
      const [row] = await tx
        .select({ total: committed })
        .from(creditEntry)
        .where(and(thisMonthsAi, ...filters));
      return Number(row?.total ?? 0);
    };
    const settings = await getAiSettings(tx, userId);
    if (
      settings.monthlyCapNanos === 0 ||
      (await used(eq(creditEntry.userId, userId))) > settings.monthlyCapNanos
    )
      throw new BillingError(
        "Your monthly AI spend cap has been reached, or there is not enough remaining for this request. Adjust the cap or choose a less expensive model.",
        402,
      );
    if (payer.organizationId) {
      const organizationId = payer.organizationId;
      const [organizationSettings, memberSettings] = await Promise.all([
        getOrganizationAiSettings(tx, organizationId),
        getOrganizationAiMember(tx, organizationId, userId),
      ]);
      // Checked again for every request, so a change stops a run in progress.
      if (!memberSettings.agentEnabled)
        throw new BillingError(agentOffMessage, 403);
      if (!organizationAllowsModel(organizationSettings.allowedModels, model))
        throw new BillingError(modelNotAllowedMessage(model), 403);
      if (
        memberSettings.monthlyCapNanos !== null &&
        (memberSettings.monthlyCapNanos === 0 ||
          (await used(
            eq(creditEntry.accountId, organizationId),
            eq(creditEntry.userId, userId),
          )) > memberSettings.monthlyCapNanos)
      )
        throw new BillingError(
          "You have reached the monthly AI spend cap your organization set for you, or there is not enough remaining for this request. Ask an organization owner or admin to raise it, or choose a less expensive model.",
          402,
        );
      if (
        organizationSettings.monthlyCapNanos === 0 ||
        (await used(eq(creditEntry.accountId, organizationId))) >
          organizationSettings.monthlyCapNanos
      )
        throw new BillingError(
          "Your organization's monthly AI spend cap has been reached. Ask an organization owner or admin to raise it.",
          402,
        );
    }
    return { id };
  });
}

/** Records the token counts the provider reported for one request. */
export async function recordRequestUsage(
  db: Pick<Db, "update">,
  {
    requestId,
    usage,
  }: {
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
  if (!requestId) return;
  const tokens = {
    inputTokens: usage.promptTokens,
    outputTokens: usage.completionTokens,
    cachedInputTokens: usage.promptTokensDetails?.cachedTokens ?? 0,
    cacheWriteInputTokens: usage.promptTokensDetails?.cacheWriteTokens ?? 0,
  };
  await db
    .update(creditEntry)
    .set({
      details: sql`coalesce(${creditEntry.details}, '{}'::jsonb) || ${JSON.stringify(tokens)}::jsonb`,
    })
    .where(eq(creditEntry.id, requestId));
}

/** Records the gateway log that prices one request. */
export async function recordRequestLog(
  db: Pick<Db, "update">,
  requestId: string,
  logId: string,
) {
  await db
    .update(creditEntry)
    .set({
      details: sql`coalesce(${creditEntry.details}, '{}'::jsonb) || ${JSON.stringify({ logId })}::jsonb`,
    })
    .where(eq(creditEntry.id, requestId));
}

type AiDetails = {
  model?: string;
  logId?: string;
  inputTokens?: number;
  outputTokens?: number;
  cachedInputTokens?: number;
  cacheWriteInputTokens?: number;
  attempts?: number;
  retryAt?: string;
};

const due = sql`coalesce((${creditEntry.details} ->> 'retryAt')::timestamptz, ${creditEntry.createdAt}) <= now()`;

/**
 * Prices AI requests whose turn has finished from their gateway logs, and
 * settles them on the ledger. Missing costs retry with backoff; after twelve
 * attempts a request waits for review.
 */
export async function reconcileAiUsage({
  db,
  requestCost,
  turnId,
  userId,
}: {
  db: Db;
  requestCost: RequestCost;
  turnId?: string;
  userId?: string;
}) {
  // A dead Worker may never reach its terminal hook. Its requests still settle.
  await db
    .update(aiTurn)
    .set({ status: "aborted", finishedAt: new Date() })
    .where(
      and(
        eq(aiTurn.status, "running"),
        sql`${aiTurn.createdAt} < now() - interval '10 minutes'`,
      ),
    );
  const rows = await db
    .select({ id: creditEntry.id })
    .from(creditEntry)
    .where(
      and(
        eq(creditEntry.meter, "ai"),
        eq(creditEntry.state, "pending"),
        due,
        sql`not exists (select 1 from ${aiTurn} where ${aiTurn.id} = ${creditEntry.turnId} and ${aiTurn.status} = 'running')`,
        turnId ? eq(creditEntry.turnId, turnId) : undefined,
        userId ? eq(creditEntry.userId, userId) : undefined,
      ),
    )
    .orderBy(creditEntry.createdAt)
    .limit(50);
  let retryAfterSeconds: number | null = rows.length === 50 ? 0 : null;
  for (const row of rows) {
    // Claim a short lease; never hold a database transaction across provider calls.
    const current = await db.transaction(async (tx) => {
      const [current] = await tx
        .select({ id: creditEntry.id, details: creditEntry.details })
        .from(creditEntry)
        .where(
          and(
            eq(creditEntry.id, row.id),
            eq(creditEntry.state, "pending"),
            due,
          ),
        )
        .for("update");
      if (!current) return null;
      await tx
        .update(creditEntry)
        .set({
          details: sql`${creditEntry.details} || jsonb_build_object('retryAt', now() + interval '2 minutes')`,
        })
        .where(eq(creditEntry.id, current.id));
      const details: AiDetails = current.details ?? {};
      return { id: current.id, details };
    });
    if (!current) continue;
    const attempts = (current.details.attempts ?? 0) + 1;
    try {
      if (!current.details.logId)
        throw new Error(
          "Gateway response did not provide a log ID; reconcile by request metadata",
        );
      const log = await requestCost({ logId: current.details.logId });
      if (log.cost == null) throw new Error("Gateway log has no cost yet");
      const base = Math.ceil(log.cost * nanoDollars);
      const inputTokens = log.tokensIn ?? current.details.inputTokens ?? null;
      const outputTokens =
        log.tokensOut ?? current.details.outputTokens ?? null;
      // Zero is an actual cost; missing counts are never treated as free.
      if (
        base > 0 &&
        (inputTokens === null ||
          outputTokens === null ||
          inputTokens + outputTokens === 0)
      )
        throw new Error("Gateway log has no billable token counts yet");
      await db.transaction((tx) =>
        settlePrepaidUsage(
          tx,
          current.id,
          BigInt((inputTokens ?? 0) + (outputTokens ?? 0)),
          aiPrice(BigInt(base)),
          {
            // `model` stays the catalog model the request asked for.
            servedModel: log.model,
            provider: log.provider ?? null,
            inputTokens,
            outputTokens,
            costNanos: base,
            markup: aiMarkup,
            attempts,
            error: null,
          },
        ),
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "AI metering failed";
      const needsReview = attempts >= 12;
      const delaySeconds = Math.min(3600, 30 * 2 ** attempts);
      await db
        .update(creditEntry)
        .set({
          ...(needsReview ? { state: "review" as const } : {}),
          details: sql`${creditEntry.details} || jsonb_build_object('attempts', ${attempts}::int, 'error', ${message}::text, 'retryAt', now() + ${delaySeconds} * interval '1 second')`,
        })
        .where(eq(creditEntry.id, current.id));
      if (!needsReview)
        retryAfterSeconds =
          retryAfterSeconds === null
            ? delaySeconds
            : Math.min(retryAfterSeconds, delaySeconds);
      console.error({
        event: "ai_metering_retry",
        requestId: current.id,
        attempts,
        needsReview,
        error: message,
      });
    }
  }
  return { retryAfterSeconds };
}

/** Saves a user's default model and monthly cap. */
export async function saveAiPreferences(
  db: Db,
  userId: string,
  preferences: { defaultModel?: string | null; monthlyCapNanos?: number },
) {
  await db.transaction(async (tx) => {
    await lockAccount(tx, userId);
    const [row] = await tx
      .select({ settings: user.settings })
      .from(user)
      .where(eq(user.id, userId));
    await tx
      .update(user)
      .set({
        settings: {
          ...parseAccountSettings(row?.settings),
          ...(preferences.defaultModel !== undefined && {
            aiModel: preferences.defaultModel,
          }),
          ...(preferences.monthlyCapNanos !== undefined && {
            aiCapNanos: preferences.monthlyCapNanos,
          }),
        },
      })
      .where(eq(user.id, userId));
  });
}
