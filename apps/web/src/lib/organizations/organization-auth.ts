import type { Db } from "@texfolia/db";
import { type createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { organization } from "better-auth/plugins/organization";
import * as v from "valibot";

import type { AuditWriter } from "#/lib/audit/audit.server";
import { forgetCompilePlans } from "#/lib/builds/plans.server";
import type { DeliverEmail } from "#/lib/email/delivery";
import { invitationEmail } from "#/lib/email/messages";
import {
  assertAccountDeletable,
  assertOrganizationPolicy,
  maxTeamsPerOrganization,
  organizationRoles,
  syncSeats,
} from "#/lib/organizations/organization-policy";
import {
  type deletionNotice,
  invalidateOrganizationAccess,
  type LiveProjects,
  type teamAccessNotice,
} from "#/lib/projects/live";

// Better Auth hooks for organizations: their roles and teams, the audit log,
// and revoking access when someone leaves. createAuth installs them.

type AuthContext = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];

export function createOrganizationPlugin({
  baseURL,
  sendInvitationEmail,
  deleting,
  teams,
  audit,
  joined,
}: {
  baseURL: string;
  sendInvitationEmail: DeliverEmail;
  deleting?: ReturnType<typeof deletionNotice>;
  teams?: ReturnType<typeof teamAccessNotice>;
  audit?: AuditWriter;
  /** Called after a user joins an organization, whose plan they now share. */
  joined?: (userId: string) => Promise<void>;
}) {
  return organization({
    roles: organizationRoles,
    // Teams group members so a project can be shared with all of them at once.
    teams: {
      enabled: true,
      defaultTeam: { enabled: false },
      allowRemovingAllTeams: true,
      maximumTeams: maxTeamsPerOrganization,
    },
    organizationHooks: {
      async afterUpdateOrganization({ organization, user }) {
        if (!organization) return;
        await audit?.({
          organizationId: organization.id,
          actorUserId: user.id,
          action: "organization.updated",
          targetType: "organization",
          targetId: organization.id,
          metadata: {
            name: organization.name,
            slug: organization.slug,
          },
        });
      },
      async afterCreateInvitation({ invitation, inviter, organization }) {
        await audit?.({
          organizationId: organization.id,
          actorUserId: inviter.id,
          action: "invitation.created",
          targetType: "invitation",
          targetId: invitation.id,
          metadata: {
            email: invitation.email,
            role: invitation.role,
          },
        });
      },
      async afterAcceptInvitation({ invitation, member, user, organization }) {
        await joined?.(member.userId);
        await audit?.({
          organizationId: organization.id,
          actorUserId: user.id,
          action: "invitation.accepted",
          targetType: "invitation",
          targetId: invitation.id,
          metadata: {
            email: invitation.email,
            role: member.role,
            memberId: member.id,
          },
        });
      },
      async afterRejectInvitation({ invitation, user, organization }) {
        await audit?.({
          organizationId: organization.id,
          actorUserId: user.id,
          action: "invitation.rejected",
          targetType: "invitation",
          targetId: invitation.id,
          metadata: {
            email: invitation.email,
            role: invitation.role,
          },
        });
      },
      async afterCancelInvitation({ invitation, cancelledBy, organization }) {
        await audit?.({
          organizationId: organization.id,
          actorUserId: cancelledBy.id,
          action: "invitation.canceled",
          targetType: "invitation",
          targetId: invitation.id,
          metadata: {
            email: invitation.email,
            role: invitation.role,
          },
        });
      },
      async afterAddMember({ member, user, organization }) {
        await joined?.(member.userId);
        await audit?.({
          organizationId: organization.id,
          actorUserId: null,
          action: "member.added",
          targetType: "member",
          targetId: member.id,
          metadata: {
            targetUserId: member.userId,
            targetEmail: user.email,
            role: member.role,
          },
        });
      },
      async afterCreateTeam({ team, user, organization }) {
        await audit?.({
          organizationId: organization.id,
          actorUserId: user?.id ?? null,
          action: "team.created",
          targetType: "team",
          targetId: team.id,
          metadata: {
            teamName: team.name,
          },
        });
      },
      async afterUpdateTeam({ team, user, organization }) {
        if (!team) return;
        await audit?.({
          organizationId: organization.id,
          actorUserId: user.id,
          action: "team.updated",
          targetType: "team",
          targetId: team.id,
          metadata: {
            teamName: team.name,
          },
        });
      },
      // Teams can be granted project access, so changes reach live channels.
      async afterAddTeamMember({ team, teamMember }) {
        await teams?.after(team.id, [teamMember.userId]);
      },
      async afterRemoveTeamMember({ team, teamMember }) {
        await teams?.after(team.id, [teamMember.userId]);
      },
      async beforeDeleteTeam({ team }) {
        await teams?.before(team.id);
      },
      async afterDeleteTeam({ team, user, organization }) {
        await teams?.after(team.id);
        await audit?.({
          organizationId: organization.id,
          actorUserId: user?.id ?? null,
          action: "team.deleted",
          targetType: "team",
          targetId: team.id,
          metadata: {
            teamName: team.name,
          },
        });
      },
      async beforeDeleteOrganization({ organization }) {
        await deleting?.before({ organizationId: organization.id });
      },
      async afterDeleteOrganization() {
        await deleting?.after();
      },
    },
    requireEmailVerificationOnInvitation: true,
    async sendInvitationEmail({ id, email, organization }) {
      const invitationURL = new URL(
        `/accept-invitation/${encodeURIComponent(id)}`,
        baseURL,
      );

      await sendInvitationEmail(
        invitationEmail({
          to: email,
          organization: organization.name,
          url: invitationURL,
        }),
      );
    },
  });
}

const previousMemberRole = new WeakMap<object, string>();
const updateRoleBodySchema = v.object({ memberId: v.string() });

/** Runs before every auth endpoint. */
export async function beforeOrganizationAuth(ctx: AuthContext) {
  await assertOrganizationPolicy(ctx);
  await assertAccountDeletable(ctx);
  // The audit entry for a role change records the role it replaced.
  if (
    ctx.path === "/organization/update-member-role" &&
    ctx.body &&
    typeof ctx.body === "object"
  ) {
    const parsed = v.safeParse(updateRoleBodySchema, ctx.body);
    if (parsed.success) {
      const existing = await ctx.context.adapter.findOne<{ role: string }>({
        model: "member",
        where: [{ field: "id", value: parsed.output.memberId }],
      });
      if (existing) previousMemberRole.set(ctx.body, existing.role);
    }
  }
}

const memberSchema = v.object({
  id: v.string(),
  organizationId: v.string(),
  userId: v.string(),
  role: v.optional(v.string()),
});
// Both endpoints return the removed member; failures return an APIError.
const memberResponseSchema = v.union([
  v.pipe(
    v.object({ member: memberSchema }),
    v.transform(({ member }) => member),
  ),
  memberSchema,
]);
const teamMemberSchema = v.object({
  id: v.string(),
  teamId: v.string(),
  userId: v.string(),
});
const teamMemberBodySchema = v.object({
  teamId: v.string(),
  userId: v.pipe(v.unknown(), v.toString()),
  organizationId: v.optional(v.string()),
});

async function recordAfterOrganizationAudit(
  ctx: AuthContext,
  audit: AuditWriter | undefined,
) {
  if (!audit) return;
  if (ctx.context.returned instanceof Error) return;

  if (ctx.path === "/organization/update-member-role") {
    const updated = v.safeParse(memberResponseSchema, ctx.context.returned);
    if (!updated.success) return;
    const session =
      ctx.context.session ??
      (await getSessionFromCtx(ctx, { disableCookieCache: true }));
    const targetUser = await ctx.context.internalAdapter.findUserById(
      updated.output.userId,
    );
    const previousRole =
      ctx.body && typeof ctx.body === "object"
        ? previousMemberRole.get(ctx.body)
        : undefined;
    await audit({
      organizationId: updated.output.organizationId,
      actorUserId: session?.user.id ?? null,
      action: "member.role_updated",
      targetType: "member",
      targetId: updated.output.id,
      metadata: {
        targetUserId: updated.output.userId,
        targetEmail: targetUser?.email ?? null,
        previousRole: previousRole ?? null,
        role: updated.output.role ?? null,
      },
    });
    return;
  }

  if (
    ctx.path === "/organization/remove-member" ||
    ctx.path === "/organization/leave"
  ) {
    const removed = v.safeParse(memberResponseSchema, ctx.context.returned);
    if (!removed.success) return;
    const leaving = ctx.path === "/organization/leave";
    const session = leaving
      ? null
      : (ctx.context.session ??
        (await getSessionFromCtx(ctx, { disableCookieCache: true })));
    const targetUser = await ctx.context.internalAdapter.findUserById(
      removed.output.userId,
    );
    await audit({
      organizationId: removed.output.organizationId,
      actorUserId: leaving ? removed.output.userId : (session?.user.id ?? null),
      action: leaving ? "member.left" : "member.removed",
      targetType: "member",
      targetId: removed.output.id,
      metadata: {
        targetUserId: removed.output.userId,
        targetEmail: targetUser?.email ?? null,
        role: removed.output.role ?? null,
      },
    });
    return;
  }

  if (
    ctx.path === "/organization/add-team-member" ||
    ctx.path === "/organization/remove-team-member"
  ) {
    const isAdd = ctx.path === "/organization/add-team-member";
    let teamId: string;
    let targetUserId: string;
    let bodyOrgId: string | undefined;
    if (isAdd) {
      const added = v.safeParse(teamMemberSchema, ctx.context.returned);
      if (!added.success) return;
      teamId = added.output.teamId;
      targetUserId = added.output.userId;
      const body = v.safeParse(teamMemberBodySchema, ctx.body);
      bodyOrgId = body.success ? body.output.organizationId : undefined;
    } else {
      const returned = ctx.context.returned;
      if (!returned || typeof returned !== "object" || !("message" in returned))
        return;
      const body = v.safeParse(teamMemberBodySchema, ctx.body);
      if (!body.success) return;
      teamId = body.output.teamId;
      targetUserId = body.output.userId;
      bodyOrgId = body.output.organizationId;
    }
    const session =
      ctx.context.session ??
      (await getSessionFromCtx(ctx, { disableCookieCache: true }));
    const teamRecord = await ctx.context.adapter.findOne<{
      id: string;
      name: string;
      organizationId: string;
    }>({
      model: "team",
      where: [{ field: "id", value: teamId }],
    });
    const organizationId =
      teamRecord?.organizationId ??
      bodyOrgId ??
      session?.session.activeOrganizationId;
    if (!organizationId) return;
    const targetUser =
      await ctx.context.internalAdapter.findUserById(targetUserId);
    await audit({
      organizationId,
      actorUserId: session?.user.id ?? null,
      action: isAdd ? "team.member_added" : "team.member_removed",
      targetType: "team",
      targetId: teamId,
      metadata: {
        teamName: teamRecord?.name ?? null,
        targetUserId,
        targetEmail: targetUser?.email ?? null,
      },
    });
  }
}

/** Runs after every auth endpoint. */
export async function afterOrganizationAuth(
  ctx: AuthContext,
  {
    db,
    live,
    audit,
  }: { db: Db; live: LiveProjects | undefined; audit?: AuditWriter },
) {
  await recordAfterOrganizationAudit(ctx, audit);
  const leaving = ctx.path === "/organization/leave";
  if (!leaving && ctx.path !== "/organization/remove-member") return;
  const removed = v.safeParse(memberResponseSchema, ctx.context.returned);
  if (!removed.success) return;
  await invalidateOrganizationAccess({ db, live, ...removed.output });
  await forgetCompilePlans(db, removed.output.userId);
  if (leaving)
    await syncSeats(ctx, { id: removed.output.userId }, [
      removed.output.organizationId,
    ]);
}
