import { STRIPE_TEAM_PRICE_ID } from "$app/env/private";
import { error, fail } from "@sveltejs/kit";
import { isAPIError } from "better-auth/api";
import { and, eq, inArray } from "drizzle-orm";

import { getStripeClient } from "#lib/server/billing/stripe-client.ts";
import { syncOrganizationSeats } from "#lib/server/billing/stripe.ts";
import {
  invitation,
  member,
  organization,
  team,
  teamMember,
  user,
} from "#lib/server/db/auth-schema.ts";

import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.user) error(401, "Unauthorized");
  const userId = locals.user.id;
  const orgs = await locals.db
    .select({
      id: organization.id,
      name: organization.name,
      slug: organization.slug,
      role: member.role,
    })
    .from(member)
    .innerJoin(organization, eq(organization.id, member.organizationId))
    .where(eq(member.userId, userId));

  const orgIds = orgs.map((o) => o.id);
  const allMembers =
    orgIds.length > 0
      ? await locals.db
          .select({
            id: member.id,
            organizationId: member.organizationId,
            userId: member.userId,
            role: member.role,
            email: user.email,
            name: user.name,
          })
          .from(member)
          .innerJoin(user, eq(user.id, member.userId))
          .where(inArray(member.organizationId, orgIds))
      : [];

  const allInvitations =
    orgIds.length > 0
      ? await locals.db
          .select({
            id: invitation.id,
            organizationId: invitation.organizationId,
            email: invitation.email,
            role: invitation.role,
            status: invitation.status,
          })
          .from(invitation)
          .where(
            and(
              inArray(invitation.organizationId, orgIds),
              eq(invitation.status, "pending"),
            ),
          )
      : [];

  const allTeams =
    orgIds.length > 0
      ? await locals.db
          .select({
            id: team.id,
            organizationId: team.organizationId,
            name: team.name,
          })
          .from(team)
          .where(inArray(team.organizationId, orgIds))
      : [];

  const teamIds = allTeams.map((t) => t.id);
  const allTeamMembers =
    teamIds.length > 0
      ? await locals.db
          .select({
            id: teamMember.id,
            teamId: teamMember.teamId,
            userId: teamMember.userId,
            email: user.email,
            name: user.name,
          })
          .from(teamMember)
          .innerJoin(user, eq(user.id, teamMember.userId))
          .where(inArray(teamMember.teamId, teamIds))
      : [];

  return {
    currentUserId: userId,
    organizations: orgs.map((o) => ({
      ...o,
      members: allMembers.filter((m) => m.organizationId === o.id),
      invitations: allInvitations.filter((i) => i.organizationId === o.id),
      teams: allTeams
        .filter((t) => t.organizationId === o.id)
        .map((t) => ({
          ...t,
          members: allTeamMembers.filter((tm) => tm.teamId === t.id),
        })),
    })),
  };
};

async function organizationAction(operation: Promise<unknown>) {
  try {
    await operation;
    return { ok: true };
  } catch (err) {
    if (!isAPIError(err)) throw err;
    return fail(err.statusCode, {
      error: err.body?.message ?? "Organization request failed.",
    });
  }
}

export const actions: Actions = {
  changeRole: async ({ request, locals }) => {
    const form = await request.formData();
    const role = form.get("role");
    if (role !== "owner" && role !== "admin" && role !== "member") {
      return fail(400, { error: "Invalid role." });
    }
    return organizationAction(
      locals.auth.api.updateMemberRole({
        headers: request.headers,
        body: {
          organizationId: String(form.get("organizationId") ?? ""),
          memberId: String(form.get("memberId") ?? ""),
          role,
        },
      }),
    );
  },

  removeMember: async ({ request, locals }) => {
    const form = await request.formData();
    return organizationAction(
      locals.auth.api.removeMember({
        headers: request.headers,
        body: {
          organizationId: String(form.get("organizationId") ?? ""),
          memberIdOrEmail: String(form.get("memberId") ?? ""),
        },
      }),
    );
  },

  leaveOrg: async ({ request, locals }) => {
    const form = await request.formData();
    const organizationId = String(form.get("organizationId") ?? "");
    const result = await organizationAction(
      locals.auth.api.leaveOrganization({
        headers: request.headers,
        body: { organizationId },
      }),
    );
    // Better Auth's leave endpoint does not run the member removal hook that syncs Stripe seats.
    const stripe = getStripeClient();
    if ("ok" in result && stripe && STRIPE_TEAM_PRICE_ID) {
      await syncOrganizationSeats(
        locals.db,
        stripe,
        organizationId,
        STRIPE_TEAM_PRICE_ID,
      ).catch(() => {});
    }
    return result;
  },

  revokeInvitation: async ({ request, locals }) => {
    const form = await request.formData();
    return organizationAction(
      locals.auth.api.cancelInvitation({
        headers: request.headers,
        body: { invitationId: String(form.get("invitationId") ?? "") },
      }),
    );
  },

  createTeam: async ({ request, locals }) => {
    const form = await request.formData();
    const name = String(form.get("name") ?? "").trim();
    if (!name) return fail(400, { error: "Team name is required." });
    return organizationAction(
      locals.auth.api.createTeam({
        headers: request.headers,
        body: {
          organizationId: String(form.get("organizationId") ?? ""),
          name,
        },
      }),
    );
  },

  deleteTeam: async ({ request, locals }) => {
    const form = await request.formData();
    return organizationAction(
      locals.auth.api.removeTeam({
        headers: request.headers,
        body: {
          organizationId: String(form.get("organizationId") ?? ""),
          teamId: String(form.get("teamId") ?? ""),
        },
      }),
    );
  },

  addTeamMember: async ({ request, locals }) => {
    const form = await request.formData();
    return organizationAction(
      locals.auth.api.addTeamMember({
        headers: request.headers,
        body: {
          organizationId: String(form.get("organizationId") ?? ""),
          teamId: String(form.get("teamId") ?? ""),
          userId: String(form.get("userId") ?? ""),
        },
      }),
    );
  },

  removeTeamMember: async ({ request, locals }) => {
    const form = await request.formData();
    return organizationAction(
      locals.auth.api.removeTeamMember({
        headers: request.headers,
        body: {
          organizationId: String(form.get("organizationId") ?? ""),
          teamId: String(form.get("teamId") ?? ""),
          userId: String(form.get("userId") ?? ""),
        },
      }),
    );
  },
};
