import type { Db } from "@texfolia/db";
import { aiOrganizationSettings } from "@texfolia/db/schema";

import { recordOrganizationAuditEvent } from "#/lib/audit/audit.server";
import { isOrgAdmin } from "#/lib/organizations/roles";

import { getOrganizationAiSettings, payerAiSpend } from "./metering";
import { prepaidPricing } from "./prepaid-pricing";
import { getPrepaidOverview } from "./prepaid.server";
import { isPaymentIssue, paymentIssueStatuses } from "./subscription-status";
import { BillingError, nanoDollars } from "./usage";

/**
 * The billing settings page: the user's organizations, and the subscriptions of
 * the selected payer (the organization, or the user) when the user may manage
 * them.
 */
export async function billingOverview(
  db: Db,
  {
    userId,
    organizationId,
    topUpId,
  }: { userId: string; organizationId?: string; topUpId?: string },
) {
  const memberships = await db.query.member.findMany({
    where: { userId },
    with: { organization: { columns: { id: true, name: true } } },
  });
  const organizations = memberships.flatMap((m) =>
    m.organization ? [m.organization] : [],
  );
  if (organizationId && !organizations.some((org) => org.id === organizationId))
    throw new Error("Organization not found");
  const selected = organizationId
    ? await db.query.organization.findFirst({
        where: { id: organizationId },
        columns: { id: true, name: true },
        with: {
          members: { columns: { userId: true, role: true } },
        },
      })
    : null;
  const membership = selected?.members.find((m) => m.userId === userId);
  const canManage = !selected || (!!membership && isOrgAdmin(membership.role));
  const subscriptions = canManage
    ? await db.query.subscription.findMany({
        where: {
          referenceId: selected?.id ?? userId,
          stripeSubscriptionId: { isNotNull: true },
          status: {
            in: [
              "active",
              "trialing",
              "past_due",
              "unpaid",
              "incomplete",
              "paused",
            ],
          },
        },
        orderBy: { periodEnd: "desc" },
      })
    : [];
  const ai =
    selected && canManage
      ? await organizationAi(db, selected.id, subscriptions)
      : null;
  const pricing = prepaidPricing();
  const prepaid =
    canManage && pricing
      ? await getPrepaidOverview(
          db,
          { referenceId: selected?.id ?? userId, organization: !!selected },
          pricing,
          topUpId,
        )
      : null;
  return {
    prepaid,
    organizations: organizations.map(({ id, name }) => ({ id, name })),
    selected: selected
      ? {
          id: selected.id,
          name: selected.name,
          seats: selected.members.length,
        }
      : null,
    canManage,
    ai,
    subscriptions: subscriptions.map(
      ({ plan, status, periodEnd, cancelAtPeriodEnd }) => ({
        plan,
        status,
        periodEnd,
        cancelAtPeriodEnd,
      }),
    ),
  };
}

/**
 * Subscriptions with a failed payment that this user can fix: their own, and
 * those of organizations where they are an owner or admin.
 */
export async function paymentIssues(db: Db, userId: string) {
  const memberships = await db.query.member.findMany({
    columns: { organizationId: true, role: true },
    where: { userId },
    with: { organization: { columns: { name: true } } },
  });
  const managed = memberships.filter((m) => isOrgAdmin(m.role));
  const subscriptions = await db.query.subscription.findMany({
    columns: { referenceId: true, status: true },
    where: {
      referenceId: {
        in: [userId, ...managed.map((m) => m.organizationId)],
      },
      stripeSubscriptionId: { isNotNull: true },
      status: { in: [...paymentIssueStatuses] },
    },
    orderBy: { periodEnd: "desc" },
  });
  const seen = new Set<string>();
  return subscriptions.flatMap(({ referenceId, status }) => {
    if (seen.has(referenceId) || !isPaymentIssue(status)) return [];
    seen.add(referenceId);
    const organization = managed.find((m) => m.organizationId === referenceId);
    return [
      {
        organizationId: organization ? referenceId : null,
        organizationName: organization?.organization?.name ?? null,
        status,
      },
    ];
  });
}

async function organizationAi(
  db: Db,
  organizationId: string,
  subscriptions: { stripeCustomerId: string | null }[],
) {
  const customerIds = [
    ...new Set(subscriptions.flatMap((s) => s.stripeCustomerId ?? [])),
  ];
  const [settings, spend] = await Promise.all([
    getOrganizationAiSettings(db, organizationId),
    payerAiSpend(db, customerIds, organizationId),
  ]);
  return {
    monthlyCapDollars: settings.monthlyCapNanos / nanoDollars,
    spentDollars: spend.spent / nanoDollars,
    reservedDollars: spend.reserved / nanoDollars,
  };
}

/** Sets an organization's shared AI spend cap. Owners and admins only. */
export async function saveOrganizationAiCap(
  db: Db,
  {
    userId,
    organizationId,
    dollars,
  }: { userId: string; organizationId: string; dollars: number },
) {
  const membership = await db.query.member.findFirst({
    columns: { role: true },
    where: { userId, organizationId },
  });
  if (!membership || !isOrgAdmin(membership.role))
    throw new BillingError(
      "Only an organization owner or admin can change its AI spend cap.",
      403,
    );
  const monthlyCapNanos = Math.round(dollars * nanoDollars);
  await db
    .insert(aiOrganizationSettings)
    .values({ organizationId, monthlyCapNanos })
    .onConflictDoUpdate({
      target: aiOrganizationSettings.organizationId,
      set: { monthlyCapNanos },
    });
  await recordOrganizationAuditEvent(db, {
    organizationId,
    actorUserId: userId,
    action: "billing.ai_cap_updated",
    targetType: "organization",
    targetId: organizationId,
    metadata: { monthlyCapDollars: dollars },
  });
}
