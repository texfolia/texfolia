import { and, desc, eq, inArray, isNotNull, isNull, or } from "drizzle-orm";

import { RequestError } from "#lib/request-error.ts";
import type { Db } from "#lib/server/db/index.ts";
import {
  member,
  project,
  projectCollaborator,
  projectJob,
  projectShareLink,
  projectTag,
  projectTeam,
  tag,
  teamMember,
  user,
} from "#lib/server/db/schema.ts";

/** Holds the token of the share link a guest opened. */
export const SHARE_COOKIE = "texfolia_share";

export type ProjectRole = "owner" | "editor" | "reviewer" | "viewer";

const roleRank: Record<ProjectRole, number> = {
  viewer: 1,
  reviewer: 2,
  editor: 3,
  owner: 4,
};

export function canWrite(role: ProjectRole): boolean {
  return roleRank[role] >= roleRank.editor;
}

export function canComment(role: ProjectRole): boolean {
  return roleRank[role] >= roleRank.reviewer;
}

export function canManage(role: ProjectRole): boolean {
  return role === "owner";
}

export function strongerRole(
  a: ProjectRole | null,
  b: ProjectRole | null,
): ProjectRole | null {
  if (!a) return b;
  if (!b) return a;
  return roleRank[a] >= roleRank[b] ? a : b;
}

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const bytes =
    typeof input === "string" ? new TextEncoder().encode(input) : input;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy.buffer);
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

/**
 * Single authoritative role computation shared by `resolveProjectAccess` and
 * `listUserProjects` so dashboard listings and project entry points always agree.
 */
export function computeProjectRole(opts: {
  orgMemberRole?: string | null;
  projectMemberRole: ProjectRole | null;
  teamRoles: readonly ProjectRole[];
  collaboratorRoles: readonly ProjectRole[];
}): ProjectRole | null {
  let role: ProjectRole | null = null;

  if (opts.orgMemberRole) {
    if (opts.orgMemberRole === "owner" || opts.orgMemberRole === "admin") {
      role = strongerRole(role, "owner");
    } else if (opts.projectMemberRole) {
      role = strongerRole(role, opts.projectMemberRole);
    }
  }

  for (const teamRole of opts.teamRoles) {
    role = strongerRole(role, teamRole);
  }

  for (const collabRole of opts.collaboratorRoles) {
    role = strongerRole(role, collabRole);
  }

  return role;
}

export interface ProjectAccess {
  project: typeof project.$inferSelect;
  role: ProjectRole;
  guest: boolean;
}

export async function resolveProjectAccess(
  db: Db,
  projectId: string,
  userId: string | null,
  shareToken?: string | null,
  opts: { includeDeleted?: boolean } = {},
): Promise<ProjectAccess | null> {
  const whereClause = opts.includeDeleted
    ? eq(project.id, projectId)
    : and(eq(project.id, projectId), isNull(project.deletedAt));

  const [proj] = await db.select().from(project).where(whereClause).limit(1);
  if (!proj) return null;

  let role: ProjectRole | null = null;
  let guest = false;

  if (userId) {
    const [[orgMember], teams, collabs] = await Promise.all([
      db
        .select({ role: member.role })
        .from(member)
        .where(
          and(
            eq(member.organizationId, proj.organizationId),
            eq(member.userId, userId),
          ),
        )
        .limit(1),
      db
        .select({ role: projectTeam.role })
        .from(projectTeam)
        .innerJoin(teamMember, eq(teamMember.teamId, projectTeam.teamId))
        .where(
          and(
            eq(projectTeam.projectId, projectId),
            eq(teamMember.userId, userId),
          ),
        ),
      db
        .select({ role: projectCollaborator.role })
        .from(projectCollaborator)
        .where(
          and(
            eq(projectCollaborator.projectId, projectId),
            eq(projectCollaborator.userId, userId),
          ),
        ),
    ]);

    role = computeProjectRole({
      orgMemberRole: orgMember?.role ?? null,
      projectMemberRole: proj.memberRole,
      teamRoles: teams.map((t) => t.role),
      collaboratorRoles: collabs.map((c) => c.role),
    });
  }

  if (!role && shareToken && !proj.deletedAt) {
    const tokenHash = await sha256Hex(shareToken);
    const [link] = await db
      .select()
      .from(projectShareLink)
      .where(
        and(
          eq(projectShareLink.projectId, projectId),
          eq(projectShareLink.tokenHash, tokenHash),
        ),
      )
      .limit(1);
    if (link) {
      role = link.role;
      guest = true;
    }
  }

  if (!role) return null;
  return { project: proj, role, guest };
}

/** Resolves someone's access to a project, or refuses it. */
export async function requireProjectAccess(
  db: Db,
  projectId: string,
  person: { userId: string | null; shareToken?: string },
  permits?: (role: ProjectRole) => boolean,
  opts?: Parameters<typeof resolveProjectAccess>[4],
) {
  const { userId, shareToken } = person;
  const access = await resolveProjectAccess(
    db,
    projectId,
    userId,
    shareToken,
    opts,
  );
  if (!access) throw new RequestError(404, "Project not found");
  if (permits && !permits(access.role))
    throw new RequestError(403, "You do not have permission to do that");
  return access;
}

export interface ListedProject {
  id: string;
  name: string;
  organizationId: string;
  role: ProjectRole;
  canManage: boolean;
  updatedAt: string;
  latestBuildId: string | null;
  tags: { name: string; color: string }[];
  collaborators: { id: string; name: string; role: string }[];
}

export async function listUserProjects(
  db: Db,
  userId: string,
  view: "all" | "trash" = "all",
  opts: { organizationId?: string; limit?: number } = {},
): Promise<ListedProject[]> {
  const [orgMemberships, teamRows, collabRows] = await Promise.all([
    db
      .select({ organizationId: member.organizationId, role: member.role })
      .from(member)
      .where(eq(member.userId, userId)),
    db
      .select({
        projectId: projectTeam.projectId,
        role: projectTeam.role,
      })
      .from(projectTeam)
      .innerJoin(teamMember, eq(teamMember.teamId, projectTeam.teamId))
      .where(eq(teamMember.userId, userId)),
    db
      .select({
        projectId: projectCollaborator.projectId,
        role: projectCollaborator.role,
      })
      .from(projectCollaborator)
      .where(eq(projectCollaborator.userId, userId)),
  ]);

  const orgRoleByOrg = new Map(
    orgMemberships.map((m) => [m.organizationId, m.role]),
  );

  const teamRolesByProject = new Map<string, ProjectRole[]>();
  for (const row of teamRows) {
    const list = teamRolesByProject.get(row.projectId) ?? [];
    list.push(row.role);
    teamRolesByProject.set(row.projectId, list);
  }

  const collabRolesByProject = new Map<string, ProjectRole[]>();
  for (const row of collabRows) {
    const list = collabRolesByProject.get(row.projectId) ?? [];
    list.push(row.role);
    collabRolesByProject.set(row.projectId, list);
  }

  if (view === "trash") {
    const adminOrgIds = orgMemberships
      .filter((m) => m.role === "owner" || m.role === "admin")
      .map((m) => m.organizationId)
      .filter((id) => !opts.organizationId || id === opts.organizationId);

    if (adminOrgIds.length === 0) return [];

    const trashed = await db
      .select()
      .from(project)
      .where(
        and(
          isNotNull(project.deletedAt),
          inArray(project.organizationId, adminOrgIds),
        ),
      )
      .orderBy(desc(project.deletedAt))
      .limit(opts.limit ?? 100);

    return trashed.map((p) => ({
      id: p.id,
      name: p.name,
      organizationId: p.organizationId,
      role: "owner" as ProjectRole,
      canManage: true,
      updatedAt: (p.deletedAt ?? p.updatedAt).toISOString(),
      latestBuildId: null,
      tags: [],
      collaborators: [],
    }));
  }

  const orgIds = orgMemberships.map((m) => m.organizationId);
  const directProjectIds = Array.from(
    new Set([...teamRolesByProject.keys(), ...collabRolesByProject.keys()]),
  );

  const scopeConditions = [];
  if (orgIds.length > 0) {
    scopeConditions.push(inArray(project.organizationId, orgIds));
  }
  if (directProjectIds.length > 0) {
    scopeConditions.push(inArray(project.id, directProjectIds));
  }
  if (scopeConditions.length === 0) return [];

  const filters = [isNull(project.deletedAt), or(...scopeConditions)];
  if (opts.organizationId) {
    filters.push(eq(project.organizationId, opts.organizationId));
  }

  const candidateRows = await db
    .select()
    .from(project)
    .where(and(...filters))
    .orderBy(desc(project.updatedAt))
    .limit(opts.limit ?? 100);

  // Filter using the exact same access calculation as resolveProjectAccess.
  const accessible: { row: typeof project.$inferSelect; role: ProjectRole }[] =
    [];
  for (const row of candidateRows) {
    const role = computeProjectRole({
      orgMemberRole: orgRoleByOrg.get(row.organizationId) ?? null,
      projectMemberRole: row.memberRole,
      teamRoles: teamRolesByProject.get(row.id) ?? [],
      collaboratorRoles: collabRolesByProject.get(row.id) ?? [],
    });
    if (role) accessible.push({ row, role });
  }

  if (accessible.length === 0) return [];

  const projectIds = accessible.map((a) => a.row.id);
  const [tags, allCollabs, succeededJobs] = await Promise.all([
    db
      .select({
        projectId: projectTag.projectId,
        name: tag.name,
        color: tag.color,
      })
      .from(projectTag)
      .innerJoin(tag, eq(tag.id, projectTag.tagId))
      .where(
        and(eq(tag.userId, userId), inArray(projectTag.projectId, projectIds)),
      ),
    db
      .select({
        projectId: projectCollaborator.projectId,
        userId: user.id,
        name: user.name,
        role: projectCollaborator.role,
      })
      .from(projectCollaborator)
      .innerJoin(user, eq(user.id, projectCollaborator.userId))
      .where(inArray(projectCollaborator.projectId, projectIds)),
    db
      .select({
        id: projectJob.id,
        projectId: projectJob.projectId,
      })
      .from(projectJob)
      .where(
        and(
          inArray(projectJob.projectId, projectIds),
          eq(projectJob.status, "succeeded"),
        ),
      )
      .orderBy(desc(projectJob.createdAt)),
  ]);

  const latestBuildByProject = new Map<string, string>();
  for (const j of succeededJobs) {
    if (!latestBuildByProject.has(j.projectId)) {
      latestBuildByProject.set(j.projectId, j.id);
    }
  }

  const tagsByProject = new Map<string, { name: string; color: string }[]>();
  for (const t of tags) {
    const list = tagsByProject.get(t.projectId) ?? [];
    list.push({ name: t.name, color: t.color });
    tagsByProject.set(t.projectId, list);
  }
  for (const list of tagsByProject.values()) {
    list.sort((a, b) => a.name.localeCompare(b.name));
  }

  const collabsByProject = new Map<
    string,
    { id: string; name: string; role: string }[]
  >();
  for (const c of allCollabs) {
    const list = collabsByProject.get(c.projectId) ?? [];
    list.push({ id: c.userId, name: c.name, role: c.role });
    collabsByProject.set(c.projectId, list);
  }

  return accessible.map(({ row, role }) => ({
    id: row.id,
    name: row.name,
    organizationId: row.organizationId,
    role,
    canManage: canManage(role),
    updatedAt: row.updatedAt.toISOString(),
    latestBuildId: latestBuildByProject.get(row.id) ?? null,
    tags: tagsByProject.get(row.id) ?? [],
    collaborators: collabsByProject.get(row.id) ?? [],
  }));
}

export async function listRecentProjects(
  db: Db,
  userId: string,
  limit = 8,
): Promise<{ id: string; name: string }[]> {
  const projects = await listUserProjects(db, userId, "all", { limit });
  return projects.map((p) => ({ id: p.id, name: p.name }));
}
