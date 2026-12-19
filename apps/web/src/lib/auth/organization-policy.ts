import {
  APIError,
  type createAuthMiddleware,
  getSessionFromCtx,
} from "better-auth/api";
import type { Member, Organization } from "better-auth/plugins/organization";

import { hasOrgRole } from "~/lib/auth/organization-roles";
import { hasRenewingSubscription } from "~/server/billing/stripe";

export type AuthContext = Parameters<
  Parameters<typeof createAuthMiddleware>[0]
>[0];

async function hasOtherOwner(
  ctx: AuthContext,
  organizationId: string,
  userId: string,
) {
  const candidates = await ctx.context.adapter.findMany<Member>({
    model: "member",
    where: [
      { field: "organizationId", value: organizationId },
      { field: "userId", operator: "ne", value: userId },
      { field: "role", operator: "contains", value: "owner" },
    ],
    limit: 10,
  });
  return candidates.some(isOwner);
}

function isOwner(member: Member) {
  return hasOrgRole(member.role, "owner");
}

/** The organizations that would have no owner without this user. */
async function solelyOwned(ctx: AuthContext, userId: string) {
  const owned = (
    await ctx.context.adapter.findMany<Member>({
      model: "member",
      where: [
        { field: "userId", value: userId },
        { field: "role", operator: "contains", value: "owner" },
      ],
    })
  ).filter(isOwner);
  const organizations: Organization[] = [];
  for (const { organizationId } of owned) {
    if (await hasOtherOwner(ctx, organizationId, userId)) continue;
    const organization = await ctx.context.adapter.findOne<Organization>({
      model: "organization",
      where: [{ field: "id", value: organizationId }],
    });
    if (organization) organizations.push(organization);
  }
  return organizations;
}

/** Why the account cannot be deleted now, or null. */
async function deletionBlock(
  ctx: AuthContext,
  user: { id: string; stripeCustomerId?: unknown },
) {
  const organizations = await solelyOwned(ctx, user.id);
  if (organizations.length)
    return {
      reason: "blocked",
      code: "SOLE_ORGANIZATION_OWNER",
      message: `You are the only owner of ${organizations.map(({ name }) => name).join(", ")}. Make someone else an owner, or delete the organization, before deleting your account.`,
    };
  const stripeClient = ctx.context.getPlugin("stripe")?.options.stripeClient;
  if (!stripeClient || typeof user.stripeCustomerId !== "string") return null;
  try {
    if (!(await hasRenewingSubscription(stripeClient, user.stripeCustomerId)))
      return null;
  } catch (error) {
    ctx.context.logger.error("Subscriptions could not be checked", error);
    return {
      reason: "unchecked",
      code: "SUBSCRIPTION_CHECK_FAILED",
      message: "Your subscription could not be checked. Try again later.",
    };
  }
  return {
    reason: "subscribed",
    code: "ACTIVE_SUBSCRIPTION",
    message:
      "Cancel your subscription in Billing settings before deleting your account.",
  };
}

/**
 * Keeps accounts from leaving an organization without an owner, whom its
 * subscription needs, and from leaving a subscription that nobody can cancel.
 */
export async function assertAccountDeletable(ctx: AuthContext) {
  const confirming = ctx.path === "/delete-user/callback";
  if (!confirming && ctx.path !== "/delete-user") return;
  const session = await getSessionFromCtx(ctx, { disableCookieCache: true });
  if (!session) return;
  const block = await deletionBlock(ctx, session.user);
  if (!block) return;
  const { reason, code, message } = block;
  // The link in the confirmation email opens in the browser.
  if (confirming) throw ctx.redirect(`/settings/account?deletion=${reason}`);
  throw new APIError(
    reason === "unchecked" ? "SERVICE_UNAVAILABLE" : "BAD_REQUEST",
    { code, message },
  );
}

/** Better Auth skips its removal hooks on voluntary leave and account deletion. */
export async function notifyMemberRemoval(
  ctx: AuthContext,
  member: { id?: string; organizationId: string; userId: string },
) {
  const hooks =
    ctx.context.getPlugin("organization")?.options?.organizationHooks;
  if (!hooks?.afterRemoveMember) return;
  const organization = await ctx.context.adapter.findOne<Organization>({
    model: "organization",
    where: [{ field: "id", value: member.organizationId }],
  });
  if (organization)
    await hooks.afterRemoveMember({
      member,
      user: { id: member.userId },
      organization,
    } as Parameters<typeof hooks.afterRemoveMember>[0]);
}

/** The organizations this user belongs to. */
export async function memberOrganizations(ctx: AuthContext, userId: string) {
  const members = await ctx.context.adapter.findMany<Member>({
    model: "member",
    where: [{ field: "userId", value: userId }],
  });
  return members.map(({ organizationId }) => organizationId);
}
