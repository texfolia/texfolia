import { asc, count, eq } from "drizzle-orm";

import type { Db } from "#/db";
import { member, organization, project } from "#/db/schema";
import { isOrgAdmin } from "#/lib/auth/organization-roles";
import { organizationTemplates } from "#/features/templates/hosted.server";

export function listUserOrganizations(
  db: Db,
  userId: string,
  order: "name" | "joined",
) {
  return db
    .select({ id: organization.id, name: organization.name, role: member.role })
    .from(member)
    .innerJoin(organization, eq(organization.id, member.organizationId))
    .where(eq(member.userId, userId))
    .orderBy(asc(order === "name" ? organization.name : member.createdAt));
}

/**
 * The organization settings page: the user's organizations, and the selected
 * one's members and teams. Invitations are for the people who manage them.
 */
export async function organizationOverview(
  db: Db,
  { userId, organizationId }: { userId: string; organizationId?: string },
) {
  const organizations = await listUserOrganizations(db, userId, "joined");
  const current = organizationId
    ? organizations.find(({ id }) => id === organizationId)
    : organizations[0];
  if (organizationId && !current) throw new Error("Organization not found");
  if (!current) return { userId, organizations, selected: null };
  const canManage = isOrgAdmin(current.role);
  const [members, invitations, projects, teams, templates] = await Promise.all([
    db.query.member.findMany({
      where: { organizationId: current.id },
      columns: { id: true, userId: true, role: true },
      with: { user: { columns: { name: true, email: true } } },
      orderBy: { createdAt: "asc" },
    }),
    canManage
      ? db.query.invitation.findMany({
          where: {
            organizationId: current.id,
            status: "pending",
            expiresAt: { gt: new Date() },
          },
          columns: { id: true, email: true, role: true, expiresAt: true },
          orderBy: { createdAt: "asc" },
        })
      : [],
    db
      .select({ count: count() })
      .from(project)
      .where(eq(project.organizationId, current.id)),
    db.query.team.findMany({
      where: { organizationId: current.id },
      columns: { id: true, name: true },
      with: { teamMembers: { columns: { userId: true } } },
      orderBy: { name: "asc" },
    }),
    canManage ? organizationTemplates(db, userId, current.id) : null,
  ]);
  return {
    userId,
    organizations,
    selected: {
      ...current,
      members: members.flatMap(({ user, ...member }) =>
        user ? [{ ...member, ...user }] : [],
      ),
      invitations,
      templates,
      // Teams group members for sharing projects; see `projectTeam`.
      teams: teams.map(({ teamMembers, ...item }) => ({
        ...item,
        userIds: teamMembers.map((teamMember) => teamMember.userId),
      })),
      // Including those in the trash, which deleting the organization deletes.
      projectCount: projects[0]?.count ?? 0,
    },
  };
}
