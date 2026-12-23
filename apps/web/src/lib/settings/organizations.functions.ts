import { queryOptions } from "@tanstack/react-query";
import { createServerFn } from "@tanstack/react-start";
import { and, eq, inArray } from "drizzle-orm";

import {
  invitation,
  member,
  organization,
  team,
  teamMember,
  user,
} from "#lib/server/db/auth-schema.ts";
import { requireUser } from "#lib/server/projects/request.ts";

const loadOrganizations = createServerFn().handler(async ({ context }) => {
  const { db } = context;
  const { id: userId } = requireUser(context);
  const organizations = await db
    .select({
      id: organization.id,
      name: organization.name,
      slug: organization.slug,
      role: member.role,
    })
    .from(member)
    .innerJoin(organization, eq(organization.id, member.organizationId))
    .where(eq(member.userId, userId));
  const ids = organizations.map(({ id }) => id);

  const [members, invitations, teams, teamMembers] = await Promise.all([
    db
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
      .where(inArray(member.organizationId, ids)),
    db
      .select({
        id: invitation.id,
        organizationId: invitation.organizationId,
        email: invitation.email,
        role: invitation.role,
      })
      .from(invitation)
      .where(
        and(
          inArray(invitation.organizationId, ids),
          eq(invitation.status, "pending"),
        ),
      ),
    db
      .select({
        id: team.id,
        organizationId: team.organizationId,
        name: team.name,
      })
      .from(team)
      .where(inArray(team.organizationId, ids)),
    db
      .select({
        id: teamMember.id,
        teamId: teamMember.teamId,
        userId: teamMember.userId,
        email: user.email,
      })
      .from(teamMember)
      .innerJoin(user, eq(user.id, teamMember.userId))
      .innerJoin(team, eq(team.id, teamMember.teamId))
      .where(inArray(team.organizationId, ids)),
  ]);

  return organizations.map((organization) => {
    const belongs = ({ organizationId }: { organizationId: string }) =>
      organizationId === organization.id;
    return {
      ...organization,
      members: members.filter(belongs),
      invitations: invitations.filter(belongs),
      teams: teams.filter(belongs).map((team) => ({
        ...team,
        members: teamMembers.filter(({ teamId }) => teamId === team.id),
      })),
    };
  });
});

/** The organizations the person is in. Better Auth's client changes them. */
export const organizationsQuery = queryOptions({
  queryKey: ["organizations"],
  queryFn: ({ signal }) => loadOrganizations({ signal }),
});

export type OrganizationDetails = Awaited<
  ReturnType<typeof loadOrganizations>
>[number];
