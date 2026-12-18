import { organization } from "better-auth/plugins/organization";
import * as v from "valibot";

import type { deletionNotice, teamAccessNotice } from "~/data/projects/live";
import {
  type AuthContext,
  notifyMemberRemoval,
} from "~/lib/auth/organization-policy";
import type { DeliverEmail } from "~/lib/email/delivery";
import { invitationEmail } from "~/lib/email/messages";

import { accountSettingsField } from "./account-settings";

// Better Auth hooks for organizations: their roles and teams,
// and revoking access when someone leaves. createAuth installs them.

export function createOrganizationPlugin({
  baseURL,
  sendInvitationEmail,
  deleting,
  teams,
  joined,
  removed,
}: {
  baseURL: string;
  sendInvitationEmail: DeliverEmail;
  deleting?: ReturnType<typeof deletionNotice>;
  teams?: ReturnType<typeof teamAccessNotice>;
  /** Called after a user joins an organization, whose plan they now share. */
  joined?: (userId: string) => Promise<void>;
  removed?: (member: {
    organizationId: string;
    userId: string;
  }) => Promise<void>;
}) {
  return organization({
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
      maximumTeams: 100,
    },
    organizationHooks: {
      async afterAcceptInvitation({ member }) {
        await joined?.(member.userId);
      },
      async afterAddMember({ member }) {
        await joined?.(member.userId);
      },
      async afterRemoveMember({ member }) {
        // Account deletion sends only IDs for Stripe. deletionNotice handles its live access.
        if (member.id) await removed?.(member);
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

const departedMember = v.object({
  id: v.string(),
  organizationId: v.string(),
  userId: v.string(),
});

// Better Auth skips afterRemoveMember when a member leaves voluntarily.
export async function afterOrganizationAuth(ctx: AuthContext) {
  if (ctx.path !== "/organization/leave") return;
  const result = v.safeParse(departedMember, ctx.context.returned);
  if (!result.success) return;
  await notifyMemberRemoval(ctx, result.output);
}
