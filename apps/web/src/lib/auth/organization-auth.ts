import type { createAuthMiddleware } from "better-auth/api";
import { organization } from "better-auth/plugins/organization";
import * as v from "valibot";

import type { Db } from "~/db";
import { forgetCompilePlans } from "~/features/builds/plans.server";
import {
  type deletionNotice,
  invalidateOrganizationAccess,
  type LiveProjects,
  type teamAccessNotice,
} from "~/features/projects/live";
import {
  assertAccountDeletable,
  assertOrganizationPolicy,
  maxTeamsPerOrganization,
  organizationRoles,
  syncSeats,
} from "~/lib/auth/organization-policy";
import type { DeliverEmail } from "~/lib/email/delivery";
import { invitationEmail } from "~/lib/email/messages";

import { accountSettingsField } from "./account-settings";

// Better Auth hooks for organizations: their roles and teams,
// and revoking access when someone leaves. createAuth installs them.

type AuthContext = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];

export function createOrganizationPlugin({
  baseURL,
  sendInvitationEmail,
  deleting,
  teams,
  joined,
}: {
  baseURL: string;
  sendInvitationEmail: DeliverEmail;
  deleting?: ReturnType<typeof deletionNotice>;
  teams?: ReturnType<typeof teamAccessNotice>;
  /** Called after a user joins an organization, whose plan they now share. */
  joined?: (userId: string) => Promise<void>;
}) {
  return organization({
    roles: organizationRoles,
    // Billing and AI controls the server owns; see `accountSettingsField`.
    schema: {
      organization: { additionalFields: { settings: accountSettingsField } },
      member: { additionalFields: { settings: accountSettingsField } },
    },
    // Teams group members so a project can be shared with all of them at once.
    teams: {
      enabled: true,
      defaultTeam: { enabled: false },
      allowRemovingAllTeams: true,
      maximumTeams: maxTeamsPerOrganization,
    },
    organizationHooks: {
      async afterAcceptInvitation({ member }) {
        await joined?.(member.userId);
      },
      async afterAddMember({ member }) {
        await joined?.(member.userId);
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
      async afterDeleteTeam({ team }) {
        await teams?.after(team.id);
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

/** Runs before every auth endpoint. */
export async function beforeOrganizationAuth(ctx: AuthContext) {
  await assertOrganizationPolicy(ctx);
  await assertAccountDeletable(ctx);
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

/** Runs after every auth endpoint. */
export async function afterOrganizationAuth(
  ctx: AuthContext,
  { db, live }: { db: Db; live: LiveProjects | undefined },
) {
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
