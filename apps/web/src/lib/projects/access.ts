import type { Db } from "@texfolia/db";
import {
  member,
  project,
  projectCollaborator,
  projectShareGrant,
  projectShareLink,
  projectTeam,
  teamMember,
} from "@texfolia/db/schema";
import { and, eq, inArray, isNull } from "drizzle-orm";

import { isOrgAdmin } from "#/lib/roles";

import {
  type ProjectAccessLevel,
  projectPermissions,
  type ProjectRole,
  roleAllows,
  strongerRole,
} from "./roles";

export type ProjectTransaction = Parameters<
  Parameters<Db["transaction"]>[0]
>[0];

export type ProjectRow = typeof project.$inferSelect;

export type ProjectAccessRequest = {
  tx: ProjectTransaction;
  projectId: string;
  userId: string;
  access?: ProjectAccessLevel;
  /** Row lock strength on `project`. Defaults to `"update"` for write access and `"share"` for read. */
  lock?: "update" | "share";
};

const sharePrefix = "share:";

export function sharePrincipal(linkId: string) {
  return `${sharePrefix}${linkId}`;
}

export function shareLinkIdOf(principal: string) {
  return principal.startsWith(sharePrefix)
    ? principal.slice(sharePrefix.length)
    : null;
}

type Granted = Map<string, { role: ProjectRole; guest: boolean }>;

function recordGrant(
  granted: Granted,
  userId: string,
  role: ProjectRole,
  guest = false,
) {
  const current = granted.get(userId);
  if (!current || strongerRole(current.role, role) !== current.role)
    granted.set(userId, { role, guest });
}

async function sharedRoles(
  tx: ProjectTransaction,
  found: Pick<ProjectRow, "id" | "organizationId">,
  userIds: readonly string[],
) {
  const granted: Granted = new Map();
  const links = new Map<string, string>();
  const accounts: string[] = [];
  for (const userId of userIds) {
    const linkId = shareLinkIdOf(userId);
    if (linkId === null) accounts.push(userId);
    else links.set(linkId, userId);
  }
  if (accounts.length) {
    const collaborators = tx
      .select({
        userId: projectCollaborator.userId,
        role: projectCollaborator.role,
      })
      .from(projectCollaborator);
    for (const { userId, role } of await (
      found.organizationId
        ? collaborators.innerJoin(
            member,
            and(
              eq(member.userId, projectCollaborator.userId),
              eq(member.organizationId, found.organizationId),
            ),
          )
        : collaborators
    )
      .where(
        and(
          eq(projectCollaborator.projectId, found.id),
          inArray(projectCollaborator.userId, accounts),
        ),
      )
      .for("share", { of: projectCollaborator }))
      recordGrant(granted, userId, role);
    if (found.organizationId)
      for (const { userId, role } of await tx
        .select({ userId: teamMember.userId, role: projectTeam.role })
        .from(projectTeam)
        .innerJoin(teamMember, eq(teamMember.teamId, projectTeam.teamId))
        .innerJoin(
          member,
          and(
            eq(member.userId, teamMember.userId),
            eq(member.organizationId, found.organizationId),
          ),
        )
        .where(
          and(
            eq(projectTeam.projectId, found.id),
            inArray(teamMember.userId, accounts),
          ),
        )
        .for("share", { of: [projectTeam, teamMember] }))
        recordGrant(granted, userId, role);
    for (const { userId, role } of await tx
      .select({ userId: projectShareGrant.userId, role: projectShareLink.role })
      .from(projectShareGrant)
      .innerJoin(
        projectShareLink,
        eq(projectShareLink.id, projectShareGrant.linkId),
      )
      .where(
        and(
          eq(projectShareGrant.projectId, found.id),
          eq(projectShareLink.projectId, found.id),
          inArray(projectShareGrant.userId, accounts),
        ),
      )
      .for("share", { of: projectShareLink }))
      recordGrant(granted, userId, role);
  }
  if (links.size)
    for (const { id } of await tx
      .select({ id: projectShareLink.id })
      .from(projectShareLink)
      .where(
        and(
          eq(projectShareLink.projectId, found.id),
          eq(projectShareLink.role, "viewer"),
          inArray(projectShareLink.id, [...links.keys()]),
        ),
      )
      .for("share")) {
      const principal = links.get(id);
      if (principal) recordGrant(granted, principal, "viewer", true);
    }
  return granted;
}

async function ownerAccess(
  tx: ProjectTransaction,
  found: ProjectRow,
  userId: string,
): Promise<{ role: ProjectRole; guest?: boolean } | null> {
  if (found.organizationId) {
    const [membership] = await tx
      .select({ role: member.role })
      .from(member)
      .where(
        and(
          eq(member.organizationId, found.organizationId),
          eq(member.userId, userId),
        ),
      )
      .for("share");
    if (!membership) return null;
    if (isOrgAdmin(membership.role)) return { role: "editor" };
    return found.organizationRole ? { role: found.organizationRole } : null;
  }
  return found.ownerId === userId ? { role: "editor" } : null;
}

export async function lockProject({
  tx,
  projectId,
  userId,
  access = "write",
  lock,
}: ProjectAccessRequest) {
  const [found] = await tx
    .select()
    .from(project)
    .where(and(eq(project.id, projectId), isNull(project.deletedAt)))
    .for(lock ?? (access === "write" ? "update" : "share"));
  if (!found) throw new Error("Project not found");
  let granted = await ownerAccess(tx, found, userId);
  if (granted?.role !== "editor") {
    const shared = (await sharedRoles(tx, found, [userId])).get(userId);
    if (shared && strongerRole(granted?.role, shared.role) === shared.role)
      granted = shared;
  }
  if (!granted || !roleAllows(granted.role, access))
    throw new Error("Project not found");
  return {
    ...found,
    ...projectPermissions(granted.role, granted.guest ?? false),
  };
}

export async function lockProjectReaders({
  tx,
  projectId,
  userIds,
}: {
  tx: ProjectTransaction;
  projectId: string;
  userIds: readonly string[];
}) {
  const readers = new Map<string, { canWrite: boolean }>();
  const [found] = await tx
    .select({
      id: project.id,
      ownerId: project.ownerId,
      organizationId: project.organizationId,
      organizationRole: project.organizationRole,
    })
    .from(project)
    .where(and(eq(project.id, projectId), isNull(project.deletedAt)))
    .for("share");
  if (!found) return readers;
  const granted = await sharedRoles(tx, found, userIds);
  const accounts = userIds.filter((userId) => shareLinkIdOf(userId) === null);
  if (accounts.length && found.organizationId) {
    for (const { userId, role } of await tx
      .select({ userId: member.userId, role: member.role })
      .from(member)
      .where(
        and(
          eq(member.organizationId, found.organizationId),
          inArray(member.userId, accounts),
        ),
      )
      .for("share")) {
      const organizationRole = isOrgAdmin(role)
        ? "editor"
        : found.organizationRole;
      if (organizationRole) recordGrant(granted, userId, organizationRole);
    }
  } else if (found.ownerId && accounts.includes(found.ownerId))
    recordGrant(granted, found.ownerId, "editor");
  for (const [userId, { role }] of granted)
    readers.set(userId, { canWrite: role === "editor" });
  return readers;
}

export async function isProjectManager(
  tx: ProjectTransaction,
  found: Pick<ProjectRow, "ownerId" | "organizationId">,
  userId: string,
) {
  if (!found.organizationId) return found.ownerId === userId;
  const [membership] = await tx
    .select({ role: member.role })
    .from(member)
    .where(
      and(
        eq(member.organizationId, found.organizationId),
        eq(member.userId, userId),
      ),
    )
    .for("share");
  return !!membership && isOrgAdmin(membership.role);
}

export async function requireProjectManager(
  tx: ProjectTransaction,
  found: Pick<ProjectRow, "ownerId" | "organizationId">,
  userId: string,
) {
  if (!found.organizationId) {
    if (found.ownerId !== userId) throw new Error("Project not found");
    return;
  }
  const [membership] = await tx
    .select({ role: member.role })
    .from(member)
    .where(
      and(
        eq(member.organizationId, found.organizationId),
        eq(member.userId, userId),
      ),
    )
    .for("share");
  if (!membership) throw new Error("Project not found");
  if (!isOrgAdmin(membership.role))
    throw new Error("Only organization owners and admins can manage projects");
}

export async function lockManagedProject(
  tx: ProjectTransaction,
  projectId: string,
  userId: string,
  deniedMessage: string,
) {
  const found = await lockProject({ tx, projectId, userId });
  await requireProjectManager(tx, found, userId).catch(() => {
    throw new Error(deniedMessage);
  });
  return found;
}

export async function availableProjectName(
  tx: ProjectTransaction,
  owner: { ownerId: string } | { organizationId: string },
  requested: string,
) {
  const rows = await tx
    .select({ name: project.name })
    .from(project)
    .where(
      and(
        "ownerId" in owner
          ? eq(project.ownerId, owner.ownerId)
          : eq(project.organizationId, owner.organizationId),
        isNull(project.deletedAt),
      ),
    );
  const names = new Set(rows.map((row) => row.name));
  let name = requested;
  for (let suffix = 2; names.has(name); suffix++)
    name = `${requested} (${suffix})`;
  return name;
}
