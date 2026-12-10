import type { ProductPlan } from "@texfolia/contracts/plans";
import type { Db } from "@texfolia/db";
import { member, subscription } from "@texfolia/db/schema";
import { and, eq, inArray, or } from "drizzle-orm";

import { type PrepaidPricing, prepaidPricing } from "./prepaid-pricing";
import type { BillingScope } from "./prepaid.server";
import { entitledStatuses } from "./subscription-status";
import { BillingError } from "./usage";

/**
 * A subscription still grants its plan until its paid period ends. Statuses
 * come from `entitledStatuses`: `past_due` keeps access while Stripe retries.
 */
function current(row: { periodEnd: Date | null }, now = new Date()) {
  return !row.periodEnd || row.periodEnd > now;
}

/** The compile plan: Team through any organization subscription, else Pro or free. */
export async function compilePlan(
  db: Db,
  userId: string,
): Promise<ProductPlan> {
  // One round trip: the user's organizations are a subquery.
  const subscriptions = (
    await db
      .select({
        plan: subscription.plan,
        referenceId: subscription.referenceId,
        periodEnd: subscription.periodEnd,
      })
      .from(subscription)
      .where(
        and(
          or(
            eq(subscription.referenceId, userId),
            inArray(
              subscription.referenceId,
              db
                .select({ id: member.organizationId })
                .from(member)
                .where(eq(member.userId, userId)),
            ),
          ),
          inArray(subscription.plan, ["pro", "team"]),
          inArray(subscription.status, [...entitledStatuses]),
        ),
      )
  ).filter((row) => current(row));
  if (
    subscriptions.some(
      (row) => row.plan === "team" || row.referenceId !== userId,
    )
  )
    return "team";
  return subscriptions.length ? "pro" : "free";
}

/** Project quotas follow the workspace that owns its sources and access grants. */
export async function projectPlan(
  db: Pick<Db, "query">,
  {
    ownerId,
    organizationId,
  }: { ownerId: string | null; organizationId: string | null },
): Promise<ProductPlan> {
  const referenceId = organizationId ?? ownerId;
  if (!referenceId) return "free";
  const plan = organizationId ? "team" : "pro";
  const subscriptions = await db.query.subscription.findMany({
    columns: { periodEnd: true },
    where: { referenceId, plan, status: { in: [...entitledStatuses] } },
  });
  return subscriptions.some((row) => current(row)) ? plan : "free";
}

/**
 * The Stripe customer and subscription that pay for this user's AI usage in a
 * project. An organization pays only for its members' usage in its own
 * projects; everywhere else, including personal projects and other
 * organizations' projects, the user's own subscription pays.
 */
export async function aiEntitlement(
  db: Pick<Db, "query">,
  userId: string,
  organizationId: string | null,
  /** Whether the user is a member of `organizationId`, when already known. */
  member?: boolean,
): Promise<AiPayer> {
  const membership = !organizationId
    ? undefined
    : member === undefined
      ? await db.query.member.findFirst({
          columns: { organizationId: true },
          where: { userId, organizationId },
        })
      : member
        ? { organizationId }
        : undefined;
  const subscriptions = await db.query.subscription.findMany({
    where: {
      referenceId: {
        in: membership ? [userId, membership.organizationId] : [userId],
      },
      plan: { in: ["pro", "team"] },
      status: { in: [...entitledStatuses] },
    },
  });
  const eligible = subscriptions.filter(
    (s) => s.stripeCustomerId && s.stripeSubscriptionId && current(s),
  );
  const subscription =
    (membership && eligible.find((s) => s.referenceId === organizationId)) ||
    eligible.find((s) => s.referenceId === userId);
  const pricing = prepaidPricing();
  if (pricing) {
    const payerOrganization =
      membership && subscription?.referenceId === organizationId
        ? organizationId
        : null;
    return {
      customerId: subscription?.stripeCustomerId ?? null,
      subscriptionId: subscription?.stripeSubscriptionId ?? null,
      organizationId: payerOrganization,
      prepaid: {
        pricing,
        scope: {
          referenceId: payerOrganization ?? userId,
          organization: !!payerOrganization,
        },
      },
    };
  }
  if (!subscription?.stripeCustomerId || !subscription.stripeSubscriptionId)
    throw new BillingError(
      organizationId && !membership
        ? "The AI agent requires your own Pro plan in projects outside your organizations. Upgrade to use AI."
        : "The AI agent requires Pro or Team. Upgrade to use AI.",
      403,
    );
  return {
    customerId: subscription.stripeCustomerId,
    subscriptionId: subscription.stripeSubscriptionId,
    /** The organization that pays, or null when the user pays. */
    organizationId:
      subscription.referenceId === userId ? null : subscription.referenceId,
  };
}
export type AiPayer = {
  organizationId: string | null;
} & (
  | { customerId: string; subscriptionId: string; prepaid?: undefined }
  | {
      customerId: string | null;
      subscriptionId: string | null;
      prepaid: { pricing: PrepaidPricing; scope: BillingScope };
    }
);

/** Whether the user can use the AI agent in a project. */
export async function hasAiEntitlement(
  db: Pick<Db, "query">,
  userId: string,
  organizationId: string | null,
) {
  try {
    await aiEntitlement(db, userId, organizationId);
    return true;
  } catch (error) {
    if (error instanceof BillingError) return false;
    throw error;
  }
}
