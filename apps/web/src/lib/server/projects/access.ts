import { and, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { unionAll } from "drizzle-orm/pg-core";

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
 * The projects that a person can open, each with the strongest role they have
 * in it. Everything that asks who can open a project asks this.
 */
export function rolesOf(db: Db, userId: string) {
  const granted = unionAll(
    db
      .select({
        projectId: sql<string>`${project.id}`.as("project_id"),
        role: sql<string>`case when ${member.role} in ('owner', 'admin') then 'owner' else ${project.memberRole}::text end`.as(
          "role",
        ),
      })
      .from(member)
      .innerJoin(project, eq(project.organizationId, member.organizationId))
      .where(eq(member.userId, userId)),
    db
      .select({
        projectId: sql<string>`${projectTeam.projectId}`.as("project_id"),
        role: sql<string>`${projectTeam.role}::text`.as("role"),
      })
      .from(teamMember)
      .innerJoin(projectTeam, eq(projectTeam.teamId, teamMember.teamId))
      .where(eq(teamMember.userId, userId)),
    db
      .select({
        projectId: sql<string>`${projectCollaborator.projectId}`.as(
          "project_id",
        ),
        role: sql<string>`${projectCollaborator.role}::text`.as("role"),
      })
      .from(projectCollaborator)
      .where(eq(projectCollaborator.userId, userId)),
  ).as("granted");
  const strongest = sql`array['owner', 'editor', 'reviewer', 'viewer']`;
  return db
    .select({
      projectId: granted.projectId,
      role: sql<ProjectRole>`(${strongest})[min(array_position(${strongest}, ${granted.role}))]`.as(
        "strongest_role",
      ),
    })
    .from(granted)
    .where(isNotNull(granted.role))
    .groupBy(granted.projectId)
    .as("access");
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
  if (userId) {
    const access = rolesOf(db, userId);
    const [found] = await db
      .select({ project, role: access.role })
      .from(project)
      .innerJoin(access, eq(access.projectId, project.id))
      .where(
        and(
          eq(project.id, projectId),
          opts.includeDeleted ? undefined : isNull(project.deletedAt),
        ),
      );
    if (found) return { ...found, guest: false };
  }
  if (!shareToken) return null;
  const [shared] = await db
    .select({ project, role: projectShareLink.role })
    .from(projectShareLink)
    .innerJoin(project, eq(project.id, projectShareLink.projectId))
    .where(
      and(
        eq(project.id, projectId),
        eq(projectShareLink.tokenHash, await sha256Hex(shareToken)),
        isNull(project.deletedAt),
      ),
    );
  return shared ? { ...shared, guest: true } : null;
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

/** The projects someone can open, or those in the trash they can restore. */
export async function listUserProjects(
  db: Db,
  userId: string,
  view: "all" | "trash" = "all",
) {
  const access = rolesOf(db, userId);
  const changedAt = view === "trash" ? project.deletedAt : project.updatedAt;
  const rows = await db
    .select({
      id: project.id,
      name: project.name,
      role: access.role,
      updatedAt: sql<Date>`${changedAt}`.mapWith(project.updatedAt),
      latestBuildId: sql<string | null>`(${db
        .select({ id: projectJob.id })
        .from(projectJob)
        .where(
          and(
            eq(projectJob.projectId, project.id),
            eq(projectJob.status, "succeeded"),
          ),
        )
        .orderBy(desc(projectJob.createdAt))
        .limit(1)})`,
      tags: sql<string[]>`array(${db
        .select({ name: tag.name })
        .from(projectTag)
        .innerJoin(tag, eq(tag.id, projectTag.tagId))
        .where(
          and(eq(projectTag.projectId, project.id), eq(tag.userId, userId)),
        )
        .orderBy(tag.name)})`,
    })
    .from(project)
    .innerJoin(access, eq(access.projectId, project.id))
    .where(
      view === "trash"
        ? and(isNotNull(project.deletedAt), eq(access.role, "owner"))
        : isNull(project.deletedAt),
    )
    .orderBy(desc(changedAt));
  return rows.map(({ updatedAt, tags, ...row }) => ({
    ...row,
    canManage: canManage(row.role),
    updatedAt: updatedAt.toISOString(),
    tags: tags.map((name) => ({ name })),
  }));
}

export function listRecentProjects(db: Db, userId: string, limit: number) {
  const access = rolesOf(db, userId);
  return db
    .select({ id: project.id, name: project.name })
    .from(project)
    .innerJoin(access, eq(access.projectId, project.id))
    .where(isNull(project.deletedAt))
    .orderBy(desc(project.updatedAt))
    .limit(limit);
}
