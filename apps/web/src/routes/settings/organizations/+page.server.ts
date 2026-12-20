import { STRIPE_SECRET_KEY, STRIPE_TEAM_PRICE_ID } from "$app/env/private";
import { fail } from "@sveltejs/kit";
import { and, eq, inArray } from "drizzle-orm";
import Stripe from "stripe";

import { syncOrganizationSeats } from "#lib/server/billing.ts";
import {
  invitation,
  member,
  organization,
  team,
  teamMember,
  user,
} from "#lib/server/db/auth-schema.ts";

import type { Actions, PageServerLoad } from "./$types";

async function requireOrgRole(
  db: App.Locals["db"],
  organizationId: string,
  userId: string,
  allowed: string[],
) {
  const [m] = await db
    .select({ id: member.id, role: member.role })
    .from(member)
    .where(
      and(eq(member.organizationId, organizationId), eq(member.userId, userId)),
    )
    .limit(1);
  if (!m || !allowed.includes(m.role)) return null;
  return m;
}

export const load: PageServerLoad = async ({ locals }) => {
  const userId = locals.user!.id;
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

export const actions: Actions = {
  changeRole: async ({ request, locals }) => {
    const fd = await request.formData();
    const organizationId = String(fd.get("organizationId") ?? "");
    const memberId = String(fd.get("memberId") ?? "");
    const nextRole = String(fd.get("role") ?? "member");
    if (!["owner", "admin", "member"].includes(nextRole)) {
      return fail(400, { error: "Invalid role." });
    }
    const actor = await requireOrgRole(
      locals.db,
      organizationId,
      locals.user!.id,
      ["owner", "admin"],
    );
    if (!actor)
      return fail(403, { error: "Only admins or owners can change roles." });
    if (nextRole === "owner" && actor.role !== "owner") {
      return fail(403, { error: "Only owners can promote to owner." });
    }
    const orgMembers = await locals.db
      .select({ id: member.id, role: member.role })
      .from(member)
      .where(eq(member.organizationId, organizationId));
    const target = orgMembers.find((m) => m.id === memberId);
    if (!target) return fail(404, { error: "Member not found." });
    const owners = orgMembers.filter((m) => m.role === "owner");
    if (target.role === "owner" && nextRole !== "owner" && owners.length <= 1) {
      return fail(400, { error: "Organization must keep at least one owner." });
    }
    await locals.db
      .update(member)
      .set({ role: nextRole })
      .where(eq(member.id, memberId));
    return { ok: true };
  },

  removeMember: async ({ request, locals }) => {
    const fd = await request.formData();
    const organizationId = String(fd.get("organizationId") ?? "");
    const memberId = String(fd.get("memberId") ?? "");
    const actor = await requireOrgRole(
      locals.db,
      organizationId,
      locals.user!.id,
      ["owner", "admin"],
    );
    if (!actor) return fail(403, { error: "Permission denied." });
    const orgMembers = await locals.db
      .select({ id: member.id, role: member.role })
      .from(member)
      .where(eq(member.organizationId, organizationId));
    const target = orgMembers.find((m) => m.id === memberId);
    if (!target) return fail(404, { error: "Member not found." });
    const owners = orgMembers.filter((m) => m.role === "owner");
    if (target.role === "owner" && owners.length <= 1) {
      return fail(400, { error: "Cannot remove the last owner." });
    }
    await locals.db.delete(member).where(eq(member.id, memberId));
    if (STRIPE_SECRET_KEY && STRIPE_TEAM_PRICE_ID) {
      await syncOrganizationSeats(
        locals.db,
        new Stripe(STRIPE_SECRET_KEY),
        organizationId,
        STRIPE_TEAM_PRICE_ID,
      ).catch(() => {});
    }
    return { ok: true };
  },

  leaveOrg: async ({ request, locals }) => {
    const fd = await request.formData();
    const organizationId = String(fd.get("organizationId") ?? "");
    const orgMembers = await locals.db
      .select({ id: member.id, userId: member.userId, role: member.role })
      .from(member)
      .where(eq(member.organizationId, organizationId));
    const mine = orgMembers.find((m) => m.userId === locals.user!.id);
    if (!mine) return fail(404, { error: "Not a member." });
    const owners = orgMembers.filter((m) => m.role === "owner");
    if (mine.role === "owner" && owners.length <= 1) {
      return fail(400, {
        error: "Transfer ownership before leaving as the last owner.",
      });
    }
    await locals.db.delete(member).where(eq(member.id, mine.id));
    if (STRIPE_SECRET_KEY && STRIPE_TEAM_PRICE_ID) {
      await syncOrganizationSeats(
        locals.db,
        new Stripe(STRIPE_SECRET_KEY),
        organizationId,
        STRIPE_TEAM_PRICE_ID,
      ).catch(() => {});
    }
    return { ok: true };
  },

  revokeInvitation: async ({ request, locals }) => {
    const fd = await request.formData();
    const organizationId = String(fd.get("organizationId") ?? "");
    const invitationId = String(fd.get("invitationId") ?? "");
    const actor = await requireOrgRole(
      locals.db,
      organizationId,
      locals.user!.id,
      ["owner", "admin"],
    );
    if (!actor) return fail(403, { error: "Permission denied." });
    await locals.db
      .update(invitation)
      .set({ status: "canceled" })
      .where(
        and(
          eq(invitation.id, invitationId),
          eq(invitation.organizationId, organizationId),
        ),
      );
    return { ok: true };
  },

  createTeam: async ({ request, locals }) => {
    const fd = await request.formData();
    const organizationId = String(fd.get("organizationId") ?? "");
    const name = String(fd.get("name") ?? "").trim();
    if (!name) return fail(400, { error: "Team name is required." });
    const actor = await requireOrgRole(
      locals.db,
      organizationId,
      locals.user!.id,
      ["owner", "admin"],
    );
    if (!actor) return fail(403, { error: "Permission denied." });
    await locals.db.insert(team).values({
      id: crypto.randomUUID(),
      name,
      organizationId,
      createdAt: new Date(),
    });
    return { ok: true };
  },

  deleteTeam: async ({ request, locals }) => {
    const fd = await request.formData();
    const organizationId = String(fd.get("organizationId") ?? "");
    const teamId = String(fd.get("teamId") ?? "");
    const actor = await requireOrgRole(
      locals.db,
      organizationId,
      locals.user!.id,
      ["owner", "admin"],
    );
    if (!actor) return fail(403, { error: "Permission denied." });
    await locals.db
      .delete(team)
      .where(and(eq(team.id, teamId), eq(team.organizationId, organizationId)));
    return { ok: true };
  },

  addTeamMember: async ({ request, locals }) => {
    const fd = await request.formData();
    const organizationId = String(fd.get("organizationId") ?? "");
    const teamId = String(fd.get("teamId") ?? "");
    const userId = String(fd.get("userId") ?? "");
    const actor = await requireOrgRole(
      locals.db,
      organizationId,
      locals.user!.id,
      ["owner", "admin"],
    );
    if (!actor) return fail(403, { error: "Permission denied." });
    const [targetTeam] = await locals.db
      .select({ id: team.id })
      .from(team)
      .where(and(eq(team.id, teamId), eq(team.organizationId, organizationId)))
      .limit(1);
    if (!targetTeam) return fail(404, { error: "Team not found." });
    const [targetMember] = await locals.db
      .select({ id: member.id })
      .from(member)
      .where(
        and(
          eq(member.organizationId, organizationId),
          eq(member.userId, userId),
        ),
      )
      .limit(1);
    if (!targetMember)
      return fail(400, { error: "User is not a member of this organization." });
    await locals.db
      .insert(teamMember)
      .values({
        id: crypto.randomUUID(),
        teamId,
        userId,
        createdAt: new Date(),
      })
      .onConflictDoNothing();
    return { ok: true };
  },

  removeTeamMember: async ({ request, locals }) => {
    const fd = await request.formData();
    const organizationId = String(fd.get("organizationId") ?? "");
    const teamMemberId = String(fd.get("teamMemberId") ?? "");
    const actor = await requireOrgRole(
      locals.db,
      organizationId,
      locals.user!.id,
      ["owner", "admin"],
    );
    if (!actor) return fail(403, { error: "Permission denied." });
    const [existing] = await locals.db
      .select({ id: teamMember.id })
      .from(teamMember)
      .innerJoin(team, eq(team.id, teamMember.teamId))
      .where(
        and(
          eq(teamMember.id, teamMemberId),
          eq(team.organizationId, organizationId),
        ),
      )
      .limit(1);
    if (!existing) return fail(404, { error: "Team member not found." });
    await locals.db.delete(teamMember).where(eq(teamMember.id, teamMemberId));
    return { ok: true };
  },
};
