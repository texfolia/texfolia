import { and, eq, gte, sql } from "drizzle-orm";

import type { Db } from "~/db";
import { creditEntry, member, organization, user } from "~/db/schema";
import {
  type AccountSettings,
  parseAccountSettings,
} from "~/lib/auth/account-settings";
import {
  hasOrgRole,
  isOrgAdmin,
  mainOrgRole,
} from "~/lib/auth/organization-roles";
import { BillingError, nanoDollars } from "~/lib/billing/usage";
import {
  type OrganizationAiControls,
  resolveUsagePeriod,
  roundDollars,
} from "~/lib/billing/usage-analytics";

import { getOrganizationAiSettings } from "./metering";
import { lockAccount } from "./prepaid.server";

/** Changes an organization's settings under its account lock. */
async function updateOrganizationSettings(
  db: Db,
  organizationId: string,
  change: (settings: AccountSettings) => Partial<AccountSettings>,
) {
  await db.transaction(async (tx) => {
    await lockAccount(tx, organizationId);
    const [row] = await tx
      .select({ settings: organization.settings })
      .from(organization)
      .where(eq(organization.id, organizationId));
    const settings = parseAccountSettings(row?.settings);
    await tx
      .update(organization)
      .set({ settings: { ...settings, ...change(settings) } })
      .where(eq(organization.id, organizationId));
  });
}

async function adminRole(db: Db, userId: string, organizationId: string) {
  const membership = await db.query.member.findFirst({
    columns: { role: true },
    where: { userId, organizationId },
  });
  if (!membership || !isOrgAdmin(membership.role))
    throw new BillingError(
      "Only an organization owner or admin can change its AI controls.",
      403,
    );
  return membership.role;
}

/**
 * The organization's AI controls and this calendar month's spend against
 * them, members closest to their cap first. Caps are monthly, so this ignores
 * the period the page shows.
 */
export async function organizationAiControls(
  db: Db,
  {
    organizationId,
    now = new Date(),
    models,
  }: {
    organizationId: string;
    now?: Date;
    /** The models on offer; null when the catalog could not be loaded. */
    models: { id: string; name: string }[] | null;
  },
): Promise<OrganizationAiControls> {
  const month = resolveUsagePeriod("current_month", now);
  const [settings, members, spend] = await Promise.all([
    getOrganizationAiSettings(db, organizationId),
    db
      .select({
        userId: member.userId,
        role: member.role,
        name: user.name,
        email: user.email,
        settings: member.settings,
      })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .where(eq(member.organizationId, organizationId)),
    db
      .select({
        userId: creditEntry.userId,
        // What the caps count: charged, or held until priced.
        nanos: sql<string>`coalesce(sum(-${creditEntry.amountNanos}) filter (where ${creditEntry.state} <> 'failed'), 0)`,
      })
      .from(creditEntry)
      .where(
        and(
          eq(creditEntry.accountId, organizationId),
          eq(creditEntry.kind, "usage"),
          eq(creditEntry.meter, "ai"),
          gte(creditEntry.createdAt, month.start),
        ),
      )
      .groupBy(creditEntry.userId),
  ]);
  const spentBy = new Map(spend.map((row) => [row.userId, Number(row.nanos)]));
  const monthSpentNanos = spend.reduce(
    (sum, row) => sum + Number(row.nanos),
    0,
  );
  const rows = members.map((row) => {
    const spentNanos = spentBy.get(row.userId) ?? 0;
    const controls = parseAccountSettings(row.settings);
    const capNanos = controls.aiCapNanos;
    // Without a member cap, the shared cap is the one they can reach.
    const limit = capNanos ?? settings.monthlyCapNanos;
    return {
      userId: row.userId,
      name: row.name,
      email: row.email,
      role: mainOrgRole(row.role),
      agentEnabled: controls.aiEnabled,
      monthlyCapDollars: capNanos === null ? null : capNanos / nanoDollars,
      monthSpentDollars: roundDollars(spentNanos / nanoDollars),
      capUsedPercent:
        limit > 0
          ? Math.round((spentNanos / limit) * 1000) / 10
          : spentNanos > 0
            ? 100
            : 0,
    };
  });
  rows.sort(
    (a, b) =>
      b.capUsedPercent - a.capUsedPercent ||
      b.monthSpentDollars - a.monthSpentDollars ||
      a.name.localeCompare(b.name),
  );
  return {
    monthlyCapDollars: settings.monthlyCapNanos / nanoDollars,
    monthSpentDollars: roundDollars(monthSpentNanos / nanoDollars),
    allowedModels: settings.allowedModels,
    privateChatTitlesVisible: settings.privateChatTitlesVisible,
    models: models && models.map(({ id, name }) => ({ id, name })),
    members: rows,
  };
}

/**
 * Sets one member's AI controls in an organization: whether the agent is
 * on for them, and their monthly cap (null for none). As Better Auth does for
 * member updates, owners and admins manage anyone but owners, whom only owners
 * manage.
 */
export async function saveOrganizationAiMember(
  db: Db,
  {
    userId,
    organizationId,
    memberId,
    agentEnabled,
    monthlyCapDollars,
  }: {
    userId: string;
    organizationId: string;
    memberId: string;
    agentEnabled: boolean;
    monthlyCapDollars: number | null;
  },
) {
  const role = await adminRole(db, userId, organizationId);
  const target = await db.query.member.findFirst({
    columns: { role: true },
    where: { userId: memberId, organizationId },
    with: { user: { columns: { email: true } } },
  });
  if (!target) throw new BillingError("Member not found.", 404);
  if (hasOrgRole(target.role, "owner") && !hasOrgRole(role, "owner"))
    throw new BillingError(
      "Only an organization owner can change an owner's AI controls.",
      403,
    );
  const monthlyCapNanos =
    monthlyCapDollars === null
      ? null
      : Math.round(monthlyCapDollars * nanoDollars);
  const where = and(
    eq(member.organizationId, organizationId),
    eq(member.userId, memberId),
  );
  // Under the organization's lock, as AI reservations read these controls.
  await db.transaction(async (tx) => {
    await lockAccount(tx, organizationId);
    const [row] = await tx
      .select({ settings: member.settings })
      .from(member)
      .where(where);
    await tx
      .update(member)
      .set({
        settings: {
          ...parseAccountSettings(row?.settings),
          aiEnabled: agentEnabled,
          aiCapNanos: monthlyCapNanos,
        },
      })
      .where(where);
  });
}

/**
 * Limits which models members may use when the organization pays; null allows
 * every model on offer, including ones added later.
 */
export async function saveOrganizationAiModels(
  db: Db,
  {
    userId,
    organizationId,
    models,
  }: { userId: string; organizationId: string; models: string[] | null },
) {
  await adminRole(db, userId, organizationId);
  const aiAllowedModels = models === null ? null : [...new Set(models)].sort();
  await updateOrganizationSettings(db, organizationId, () => ({
    aiAllowedModels,
  }));
}

/**
 * Whether owners and admins see the titles of members' private chats on the
 * usage page. Members are told in the chat while it is on.
 */
export async function saveOrganizationAiChatTitles(
  db: Db,
  {
    userId,
    organizationId,
    privateChatTitlesVisible,
  }: {
    userId: string;
    organizationId: string;
    privateChatTitlesVisible: boolean;
  },
) {
  await adminRole(db, userId, organizationId);
  await updateOrganizationSettings(db, organizationId, () => ({
    aiChatTitlesVisible: privateChatTitlesVisible,
  }));
}

/** Sets the organization's shared monthly AI cap. */
export async function setOrganizationAiCap(
  db: Db,
  organizationId: string,
  monthlyCapNanos: number,
) {
  await updateOrganizationSettings(db, organizationId, () => ({
    aiCapNanos: monthlyCapNanos,
  }));
}
