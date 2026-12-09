import type { Db } from "@texfolia/db";
import {
  aiOrganizationMember,
  aiOrganizationSettings,
  aiRequest,
  aiRun,
  member,
  user,
} from "@texfolia/db/schema";
import { and, eq, gte, inArray, sql } from "drizzle-orm";

import { recordOrganizationAuditEvent } from "#/lib/audit/audit.server";
import { hasOrgRole, isOrgAdmin, mainOrgRole } from "#/lib/organizations/roles";

import {
  aiRunReservationWindowMs,
  getOrganizationAiSettings,
} from "./metering";
import { BillingError, nanoDollars } from "./usage";
import {
  type OrganizationAiControls,
  resolveUsagePeriod,
  roundDollars,
} from "./usage-analytics";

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
    customerIds,
    now = new Date(),
    models,
  }: {
    organizationId: string;
    customerIds: string[];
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
        assistantEnabled: aiOrganizationMember.assistantEnabled,
        monthlyCapNanos: aiOrganizationMember.monthlyCapNanos,
      })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .leftJoin(
        aiOrganizationMember,
        and(
          eq(aiOrganizationMember.organizationId, member.organizationId),
          eq(aiOrganizationMember.userId, member.userId),
        ),
      )
      .where(eq(member.organizationId, organizationId)),
    customerIds.length
      ? db
          .select({
            userId: aiRun.userId,
            // What the caps count: charged, or reserved until priced.
            nanos: sql<string>`coalesce(sum(coalesce(${aiRequest.chargedNanos}, ${aiRequest.reservedNanos})), 0)`,
          })
          .from(aiRequest)
          .innerJoin(aiRun, eq(aiRun.id, aiRequest.runId))
          .where(
            and(
              inArray(aiRun.stripeCustomerId, customerIds),
              gte(aiRequest.createdAt, month.start),
              gte(
                aiRun.createdAt,
                new Date(month.start.getTime() - aiRunReservationWindowMs),
              ),
            ),
          )
          .groupBy(aiRun.userId)
      : Promise.resolve([]),
  ]);
  const spentBy = new Map(spend.map((row) => [row.userId, Number(row.nanos)]));
  const monthSpentNanos = spend.reduce(
    (sum, row) => sum + Number(row.nanos),
    0,
  );
  const rows = members.map((row) => {
    const spentNanos = spentBy.get(row.userId) ?? 0;
    const capNanos = row.monthlyCapNanos ?? null;
    // Without a member cap, the shared cap is the one they can reach.
    const limit = capNanos ?? settings.monthlyCapNanos;
    return {
      userId: row.userId,
      name: row.name,
      email: row.email,
      role: mainOrgRole(row.role),
      assistantEnabled: row.assistantEnabled ?? true,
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
 * Sets one member's AI controls in an organization: whether the assistant is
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
    assistantEnabled,
    monthlyCapDollars,
  }: {
    userId: string;
    organizationId: string;
    memberId: string;
    assistantEnabled: boolean;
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
  await db
    .insert(aiOrganizationMember)
    .values({
      organizationId,
      userId: memberId,
      assistantEnabled,
      monthlyCapNanos,
    })
    .onConflictDoUpdate({
      target: [
        aiOrganizationMember.organizationId,
        aiOrganizationMember.userId,
      ],
      set: { assistantEnabled, monthlyCapNanos },
    });
  await recordOrganizationAuditEvent(db, {
    organizationId,
    actorUserId: userId,
    action: "billing.ai_member_updated",
    targetType: "member",
    targetId: memberId,
    metadata: {
      email: target.user?.email,
      assistantEnabled,
      monthlyCapDollars,
    },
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
  const allowedModels = models === null ? null : [...new Set(models)].sort();
  await getOrganizationAiSettings(db, organizationId);
  await db
    .update(aiOrganizationSettings)
    .set({ allowedModels })
    .where(eq(aiOrganizationSettings.organizationId, organizationId));
  await recordOrganizationAuditEvent(db, {
    organizationId,
    actorUserId: userId,
    action: "billing.ai_models_updated",
    targetType: "organization",
    targetId: organizationId,
    metadata: { modelCount: allowedModels?.length ?? null },
  });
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
  await getOrganizationAiSettings(db, organizationId);
  await db
    .update(aiOrganizationSettings)
    .set({ privateChatTitlesVisible })
    .where(eq(aiOrganizationSettings.organizationId, organizationId));
  await recordOrganizationAuditEvent(db, {
    organizationId,
    actorUserId: userId,
    action: "billing.ai_chat_titles_updated",
    targetType: "organization",
    targetId: organizationId,
    metadata: { privateChatTitlesVisible },
  });
}
