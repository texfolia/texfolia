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
import { and, eq, getColumns, inArray, isNull, sql } from "drizzle-orm";

import { isOrgAdmin } from "#/lib/organizations/roles";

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

/**
 * Row lock strength on `project`; the grants that decide access are share
 * locked unless this is `"none"`. `"none"` reads without locks, for read-only
 * requests that must not wait for a save holding the project lock.
 */
export type ProjectLock = "update" | "share" | "none";

export type ProjectAccessRequest = {
  projectId: string;
  userId: string;
  access?: ProjectAccessLevel;
} & (
  | {
      tx: ProjectTransaction;
      /** Defaults to `"update"` for write access and `"share"` for read. */
      lock?: ProjectLock;
    }
  // Locks last only as long as a transaction.
  | { tx: Db; lock: "none" }
);

const sharePrefix = "share:";

export function sharePrincipal(linkId: string) {
  return `${sharePrefix}${linkId}`;
}

export function shareLinkIdOf(principal: string) {
  return principal.startsWith(sharePrefix)
    ? principal.slice(sharePrefix.length)
    : null;
}

type Grant = {
  kind: "member" | "collaborator" | "team" | "share" | "link";
  principal: string;
  // An organization role string for "member", else a project role.
  role: string;
};

type Granted = Map<string, { role: ProjectRole; guest: boolean }>;

function recordGrant(
  granted: Granted,
  principal: string,
  role: ProjectRole | null,
  guest = false,
) {
  if (!role) return;
  const current = granted.get(principal);
  if (!current || strongerRole(current.role, role) !== current.role)
    granted.set(principal, { role, guest });
}

/**
 * Reads the live project and every grant that gives one of `principals`
 * access to it, in one statement. The project row is locked first and each
 * grant is read through it, in the same order as the separate queries this
 * replaces, so a revocation that holds the project lock cannot deadlock with
 * it. A grant deleted while this waited for that lock is skipped.
 */
async function projectGrants(
  tx: ProjectTransaction | Db,
  projectId: string,
  principals: readonly string[],
  lock: ProjectLock,
) {
  const accounts: string[] = [];
  const links = new Map<string, string>();
  for (const principal of principals) {
    const linkId = shareLinkIdOf(principal);
    if (linkId === null) accounts.push(principal);
    else links.set(linkId, principal);
  }
  const locked = lock !== "none";
  // `$dynamic()` returns the same builder, so `.for()` on it adds the locking
  // clause without changing the static type the CTE below infers its row from.
  const live = tx
    .select()
    .from(project)
    .where(and(eq(project.id, projectId), isNull(project.deletedAt)));
  if (locked) live.$dynamic().for(lock);
  const p = tx.$with("p").as(live);
  const projectIdOfP = sql`(select ${p.id} from ${p})`;

  const members = tx
    .select({ principal: member.userId, role: member.role })
    .from(member)
    .where(
      and(
        eq(member.organizationId, sql`(select ${p.organizationId} from ${p})`),
        inArray(member.userId, accounts),
      ),
    );
  const collaborators = tx
    .select({
      principal: projectCollaborator.userId,
      role: projectCollaborator.role,
    })
    .from(projectCollaborator)
    .where(
      and(
        eq(projectCollaborator.projectId, projectIdOfP),
        inArray(projectCollaborator.userId, accounts),
      ),
    );
  const teams = tx
    .select({ principal: teamMember.userId, role: projectTeam.role })
    .from(projectTeam)
    .innerJoin(teamMember, eq(teamMember.teamId, projectTeam.teamId))
    .where(
      and(
        eq(projectTeam.projectId, projectIdOfP),
        inArray(teamMember.userId, accounts),
      ),
    );
  const shares = tx
    .select({
      principal: projectShareGrant.userId,
      role: projectShareLink.role,
    })
    .from(projectShareGrant)
    .innerJoin(
      projectShareLink,
      eq(projectShareLink.id, projectShareGrant.linkId),
    )
    .where(
      and(
        eq(projectShareGrant.projectId, projectIdOfP),
        eq(projectShareLink.projectId, projectIdOfP),
        inArray(projectShareGrant.userId, accounts),
      ),
    );
  // A guest opens view links only.
  const guestLinks = tx
    .select({ principal: projectShareLink.id, role: projectShareLink.role })
    .from(projectShareLink)
    .where(
      and(
        eq(projectShareLink.projectId, projectIdOfP),
        eq(projectShareLink.role, "viewer"),
        inArray(projectShareLink.id, [...links.keys()]),
      ),
    );
  if (locked) {
    members.$dynamic().for("share");
    collaborators.$dynamic().for("share", { of: projectCollaborator });
    teams.$dynamic().for("share", { of: [projectTeam, teamMember] });
    shares.$dynamic().for("share", { of: projectShareLink });
    guestLinks.$dynamic().for("share");
  }
  const m = tx.$with("m").as(members);
  const c = tx.$with("c").as(collaborators);
  const t = tx.$with("t").as(teams);
  const s = tx.$with("s").as(shares);
  const k = tx.$with("k").as(guestLinks);

  // The grants run only for a found project: the subquery reads `p`'s row.
  const [row] = await tx
    .with(p, m, c, t, s, k)
    .select({
      ...getColumns(p),
      grants: sql<Grant[]>`(
        select coalesce(json_agg(g), '[]'::json) from (
          select 'member' as kind, ${m.principal} as principal, ${m.role} as role from ${m}
          union all select 'collaborator', ${c.principal}, ${c.role}::text from ${c}
          union all select 'team', ${t.principal}, ${t.role}::text from ${t}
          union all select 'share', ${s.principal}, ${s.role}::text from ${s}
          union all select 'link', ${k.principal}::text, ${k.role}::text from ${k}
        ) g
      )`,
    })
    .from(p);
  if (!row) return null;
  const { grants, ...found } = row;

  const granted: Granted = new Map();
  const memberships = new Set<string>();
  for (const grant of grants) {
    if (grant.kind !== "member") continue;
    memberships.add(grant.principal);
    recordGrant(
      granted,
      grant.principal,
      isOrgAdmin(grant.role) ? "editor" : found.organizationRole,
    );
  }
  if (
    !found.organizationId &&
    found.ownerId &&
    accounts.includes(found.ownerId)
  )
    recordGrant(granted, found.ownerId, "editor");
  for (const grant of grants) {
    const role = grant.role as ProjectRole;
    if (grant.kind === "link") {
      const principal = links.get(grant.principal);
      if (principal) recordGrant(granted, principal, role, true);
    } else if (grant.kind === "share") {
      recordGrant(granted, grant.principal, role);
    } else if (
      grant.kind !== "member" &&
      // People and teams count in an organization only while members.
      (!found.organizationId || memberships.has(grant.principal))
    ) {
      recordGrant(granted, grant.principal, role);
    }
  }
  return { found, granted, grants };
}

async function resolveProject({
  tx,
  projectId,
  userId,
  access = "write",
  lock,
}: ProjectAccessRequest) {
  const result = await projectGrants(
    tx,
    projectId,
    [userId],
    lock ?? (access === "write" ? "update" : "share"),
  );
  const granted = result?.granted.get(userId);
  if (!result || !granted || !roleAllows(granted.role, access))
    throw new Error("Project not found");
  const membership = result.grants.find(
    (grant) => grant.kind === "member" && grant.principal === userId,
  );
  const manager = result.found.organizationId
    ? !!membership && isOrgAdmin(membership.role)
    : result.found.ownerId === userId;
  return {
    found: result.found,
    granted,
    manager,
    organizationMember: !!membership,
  };
}

/**
 * Checks that `userId` (an account or a share principal) has `access` to the
 * live project, locking it as `lock` says, in one round trip.
 */
export async function lockProject(request: ProjectAccessRequest) {
  const { found, granted, organizationMember } = await resolveProject(request);
  return {
    ...found,
    ...projectPermissions(granted.role, granted.guest),
    /** The user is a member of the organization that owns the project. */
    organizationMember,
  };
}

/**
 * `lockProject` for a read-only request, which takes no locks, plus whether
 * the user manages the project, from the same statement.
 */
export async function readProjectAccess(
  request: Omit<ProjectAccessRequest, "tx" | "lock"> & { tx: Db },
) {
  const { found, granted, manager } = await resolveProject({
    ...request,
    lock: "none",
  });
  return {
    ...found,
    ...projectPermissions(granted.role, granted.guest),
    manager,
  };
}

/**
 * The ids of projects `userId` may open, live or not: ones they own or
 * collaborate on; organization projects open to every member, shared with them
 * or one of their teams, or any when they manage the organization; and any
 * whose share link they redeemed. Mirrors `lockProject`.
 *
 * Each branch of the union finds candidates through an index on the viewer's
 * own rows (ownership, grants, memberships), so the cost follows how many
 * projects the viewer can open rather than how many exist. A single filter
 * with ORed EXISTS subqueries instead made Postgres walk every live project.
 */
export function accessibleProjectIds(userId: string) {
  return sql`
    select ${project.id} from ${project}
    where ${project.ownerId} = ${userId} and ${project.organizationId} is null
    union all
    select ${projectCollaborator.projectId} from ${projectCollaborator}
    inner join ${project} on ${project.id} = ${projectCollaborator.projectId}
    where ${projectCollaborator.userId} = ${userId} and (
      ${project.organizationId} is null
      or exists (select 1 from ${member} where ${member.organizationId} = ${project.organizationId} and ${member.userId} = ${userId})
    )
    union all
    select ${project.id} from ${member}
    inner join ${project} on ${project.organizationId} = ${member.organizationId}
    where ${member.userId} = ${userId} and (
      ${project.organizationRole} is not null
      -- Better Auth stores roles comma-separated, e.g. "admin,member".
      or string_to_array(replace(${member.role}, ' ', ''), ',') && array['owner', 'admin']
    )
    union all
    select ${projectTeam.projectId} from ${teamMember}
    inner join ${projectTeam} on ${projectTeam.teamId} = ${teamMember.teamId}
    inner join ${project} on ${project.id} = ${projectTeam.projectId}
    inner join ${member} on ${member.organizationId} = ${project.organizationId} and ${member.userId} = ${userId}
    where ${teamMember.userId} = ${userId}
    union all
    select ${projectShareGrant.projectId} from ${projectShareGrant}
    where ${projectShareGrant.userId} = ${userId}
  `;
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
  const result = await projectGrants(tx, projectId, userIds, "share");
  for (const [userId, { role }] of result?.granted ?? [])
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
  const { found, granted, manager } = await resolveProject({
    tx,
    projectId,
    userId,
  });
  if (!manager) throw new Error(deniedMessage);
  return {
    ...found,
    ...projectPermissions(granted.role, granted.guest),
  };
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

const accessVerbs: Record<ProjectAccessLevel, string> = {
  read: "view",
  comment: "comment on",
  write: "edit",
};

export async function requireProjectAccess({
  access,
  ...request
}: {
  tx: Db;
  projectId: string;
  userId: string;
  access: ProjectAccessLevel;
}) {
  const project = await readProjectAccess({ ...request, access: "read" });
  if (
    (access === "write" && !project.canWrite) ||
    (access === "comment" && !project.canComment)
  )
    throw new Error(
      `You can't ${accessVerbs[access]} this project: your role is ${project.role}.`,
    );
  return project;
}
