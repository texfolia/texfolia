import type { Db } from "@texfolia/db";
import {
  member,
  project,
  projectCollaborator,
  projectNode,
  projectShareGrant,
  projectTag,
  projectTeam,
  tag,
  teamMember,
  user,
} from "@texfolia/db/schema";
import { CONFIG_FILENAME } from "@texfolia/latex";
import { parseConfig } from "@texfolia/lint";
import { and, eq, inArray, sql } from "drizzle-orm";
import type * as v from "valibot";

import { hasAiEntitlement } from "#/lib/billing/entitlements";
import { commentsVersion } from "#/lib/comments/project-comments.server";
import { isOrgAdmin } from "#/lib/roles";
import type { SourceBucket } from "#/lib/storage/server";

import { lockProject } from "./access";
import { projectMainFile } from "./main-file";
import { gitVersion } from "./metadata.server";
import { projectPaths } from "./paths";
import { projectSettings } from "./project-config";
import type {
  createProjectSchema,
  projectTagsSchema,
  renameProjectSchema,
} from "./project.schema";
import { projectPermissions, type ProjectRole, strongerRole } from "./roles";

type ProjectOwner = { db: Db; ownerId: string };

export async function createProject({
  db,
  ownerId,
  data,
}: ProjectOwner & { data: v.InferOutput<typeof createProjectSchema> }) {
  return db.transaction(async (tx) => {
    const [newProject] = await tx
      .insert(project)
      .values({
        id: data.id,
        ownerId,
        name: data.name,
      })
      .returning();

    if (!newProject) {
      tx.rollback();
      throw new Error("Failed to create project");
    }

    const [newNode] = await tx
      .insert(projectNode)
      .values({
        projectId: newProject.id,
        name: data.name,
        kind: "folder",
        sizeBytes: 0n,
      })
      .returning();

    if (!newNode) {
      tx.rollback();
      throw new Error("Failed to create node");
    }

    await tx.insert(projectNode).values({
      projectId: newProject.id,
      parentId: newNode.id,
      name: "main.tex",
      kind: "text",
      sizeBytes: 0n,
    });

    const owner = await tx.query.user.findFirst({
      where: { id: ownerId },
      columns: { id: true, name: true, image: true },
    });
    return {
      ...newProject,
      collaborators: [],
      owner: owner ?? null,
      people: owner ? [{ ...owner, role: "owner" }] : [],
      tags: [],
      ...projectPermissions("editor"),
      canManage: true,
    };
  });
}

const projectPageSize = 100;
const maxProjectPageSize = 200;

// Projects the viewer may open: live personal projects they own or collaborate
// on; organization projects open to every member, or shared with them or one
// of their teams, or any project when they manage the organization; and any
// project whose share link they redeemed. Mirrors `lockProject`. The filter
// compiles to EXISTS subqueries, so access costs no extra round trip.
type ProjectFilter = Extract<
  NonNullable<Parameters<Db["query"]["project"]["findMany"]>[0]>["where"],
  object
>;

export function accessibleProjects(userId: string): ProjectFilter {
  return {
    deletedAt: { isNull: true },
    RAW: (t) => sql`(
      (${t.organizationId} is null and (
        ${t.ownerId} = ${userId}
        or exists (select 1 from ${projectCollaborator} where ${projectCollaborator.projectId} = ${t.id} and ${projectCollaborator.userId} = ${userId})
      ))
      or exists (
        select 1 from ${member}
        where ${member.organizationId} = ${t.organizationId} and ${member.userId} = ${userId}
        and (
          ${t.organizationRole} is not null
          -- Better Auth stores roles comma-separated, e.g. "admin,member".
          or string_to_array(replace(${member.role}, ' ', ''), ',') && array['owner', 'admin']
          or exists (select 1 from ${projectCollaborator} where ${projectCollaborator.projectId} = ${t.id} and ${projectCollaborator.userId} = ${userId})
          or exists (
            select 1 from ${projectTeam}
            inner join ${teamMember} on ${teamMember.teamId} = ${projectTeam.teamId}
            where ${projectTeam.projectId} = ${t.id} and ${teamMember.userId} = ${userId}
          )
        )
      )
      or exists (select 1 from ${projectShareGrant} where ${projectShareGrant.projectId} = ${t.id} and ${projectShareGrant.userId} = ${userId})
    )`,
  };
}

// The strongest role among the grants `getProjects` loads, as `lockProject`
// computes it.
function viewerRole(
  row: {
    ownerId: string | null;
    organizationId: string | null;
    organizationRole: ProjectRole | null;
    collaborators: { userId: string; role: ProjectRole }[];
    shareGrants: { link: { role: ProjectRole } | null }[];
    teams: { role: ProjectRole }[];
  },
  organization: { viewerRole: string | undefined } | undefined,
  userId: string,
): ProjectRole {
  let role: ProjectRole | null = null;
  for (const grant of row.shareGrants)
    role = strongerRole(role, grant.link?.role ?? null);
  if (!row.organizationId) {
    if (row.ownerId === userId) return "editor";
  } else {
    const membership = organization?.viewerRole;
    if (!membership) return role ?? "viewer";
    if (isOrgAdmin(membership)) return "editor";
    role = strongerRole(role, row.organizationRole);
    for (const team of row.teams) role = strongerRole(role, team.role);
  }
  for (const person of row.collaborators)
    if (person.userId === userId) role = strongerRole(role, person.role);
  return role ?? "viewer";
}

type Person = { id: string; name: string; image: string | null; role: string };

// Each organization's members, loaded once for the page. Every project row of
// an organization shares the same `people` array, so the response serializer
// (seroval, which writes a repeated object as a reference) sends each member
// once per page instead of once per project.
async function organizationPeople(
  db: Db,
  organizationIds: readonly string[],
  userId: string,
) {
  const byOrganization = new Map<
    string,
    { people: Person[]; viewerRole: string | undefined }
  >();
  if (!organizationIds.length) return byOrganization;
  const members = await db.query.member.findMany({
    columns: { organizationId: true, userId: true, role: true },
    with: { user: { columns: { id: true, name: true, image: true } } },
    where: { organizationId: { in: [...organizationIds] } },
    orderBy: { createdAt: "asc" },
  });
  for (const id of organizationIds)
    byOrganization.set(id, { people: [], viewerRole: undefined });
  for (const person of members) {
    const entry = byOrganization.get(person.organizationId);
    if (!entry) continue;
    if (person.userId === userId) entry.viewerRole = person.role;
    if (person.user) entry.people.push({ ...person.user, role: person.role });
  }
  return byOrganization;
}

// One relational query loads access, tags and people per project; members of
// the page's organizations load once after it. Most recently updated first.
// The cursor is the last project ID of the previous page; comparing against
// that row's stored timestamp keeps the microsecond precision a JS Date would
// lose.
export async function getProjects({
  db,
  userId,
  limit = projectPageSize,
  cursor,
}: {
  db: Db;
  userId: string;
  limit?: number;
  cursor?: string;
}) {
  const take = Math.min(Math.max(Math.trunc(limit), 1), maxProjectPageSize);
  const rows = await db.query.project.findMany({
    with: {
      owner: { columns: { id: true, name: true, image: true } },
      collaborators: {
        with: {
          user: { columns: { id: true, name: true, image: true } },
        },
      },
      // Only the viewer's own grants decide their role.
      shareGrants: {
        columns: { userId: true },
        where: { userId },
        with: { link: { columns: { role: true } } },
      },
      teams: {
        columns: { role: true },
        where: { team: { teamMembers: { userId } } },
      },
      // Tags are private to each user, so only the viewer's catalog applies.
      tags: { columns: { name: true }, where: { userId } },
    },
    where: {
      AND: [
        accessibleProjects(userId),
        cursor
          ? {
              RAW: (table) => sql`(${table.updatedAt}, ${table.id}) < (
          select ${project.updatedAt}, ${project.id}
          from ${project}
          where ${project.id} = ${cursor}
        )`,
            }
          : {},
      ],
    },
    orderBy: { updatedAt: "desc", id: "desc" },
    limit: take + 1,
  });

  const page = rows.slice(0, take);
  const organizations = await organizationPeople(
    db,
    [...new Set(page.flatMap((row) => row.organizationId ?? []))],
    userId,
  );
  return {
    projects: page.map(({ tags, shareGrants, teams, ...row }) => {
      const organization = row.organizationId
        ? organizations.get(row.organizationId)
        : undefined;
      return {
        ...row,
        tags: tags.map((item) => item.name).sort(),
        people:
          organization?.people ??
          ([
            ...(row.owner ? [{ ...row.owner, role: "owner" }] : []),
            ...row.collaborators.flatMap((person) =>
              person.user ? [{ ...person.user, role: person.role }] : [],
            ),
          ] satisfies Person[]),
        ...projectPermissions(
          viewerRole({ ...row, shareGrants, teams }, organization, userId),
        ),
        canManage:
          row.ownerId === userId ||
          (organization?.viewerRole !== undefined &&
            isOrgAdmin(organization.viewerRole)),
      };
    }),
    nextCursor: rows.length > take ? (page.at(-1)?.id ?? null) : null,
  };
}

export async function renameProject({
  db,
  ownerId,
  data,
}: ProjectOwner & { data: v.InferOutput<typeof renameProjectSchema> }) {
  await db.transaction(async (tx) => {
    await lockProject({ tx, projectId: data.projectId, userId: ownerId });
    await tx
      .update(project)
      .set({ name: data.name })
      .where(eq(project.id, data.projectId));
  });
}

export async function setProjectTags({
  db,
  ownerId,
  data,
}: ProjectOwner & { data: v.InferOutput<typeof projectTagsSchema> }) {
  await db.transaction(async (tx) => {
    // Private labels serialize per user, including when that user labels different projects.
    await tx
      .select({ id: user.id })
      .from(user)
      .where(eq(user.id, ownerId))
      .for("update");
    await lockProject({
      tx,
      projectId: data.projectId,
      userId: ownerId,
      access: "read",
    });
    const ownTags = await tx
      .select({ id: tag.id })
      .from(tag)
      .where(eq(tag.userId, ownerId));
    if (ownTags.length)
      await tx.delete(projectTag).where(
        and(
          eq(projectTag.projectId, data.projectId),
          inArray(
            projectTag.tagId,
            ownTags.map((item) => item.id),
          ),
        ),
      );
    if (!data.tags.length) return;
    await tx
      .insert(tag)
      .values(data.tags.map((name) => ({ userId: ownerId, name })))
      .onConflictDoNothing();
    const selected = await tx
      .select({ id: tag.id })
      .from(tag)
      .where(and(eq(tag.userId, ownerId), inArray(tag.name, data.tags)));
    await tx
      .insert(projectTag)
      .values(
        selected.map((item) => ({ projectId: data.projectId, tagId: item.id })),
      );
  });
}

export async function getProject({
  db,
  ownerId,
  projectId,
  bucket,
}: ProjectOwner & {
  projectId: string;
  bucket?: SourceBucket;
}) {
  const { result, permissions, extras } = await db.transaction(async (tx) => {
    const { role, canWrite, canComment } = await lockProject({
      tx,
      projectId,
      userId: ownerId,
      access: "read",
    });
    const result = await tx.query.project.findFirst({
      where: {
        id: projectId,
        deletedAt: { isNull: true },
      },
      with: {
        nodes: {
          where: { deletedAt: { isNull: true } },
        },
      },
    });
    if (!result) throw new Error("Project not found");
    const permissions = { role, canWrite, canComment };
    const extras = {
      commentsVersion: await commentsVersion(tx, projectId, canComment),
      gitVersion: await gitVersion(tx, projectId),
      assistantAvailable: await hasAiEntitlement(
        tx,
        ownerId,
        result.organizationId,
      ),
    };
    return { result, permissions, extras };
  });
  const sourceVersions: Record<
    string,
    { objectKey: string | null; updatedAt: number }
  > = {};
  for (const node of result.nodes)
    if (node.kind !== "folder")
      sourceVersions[node.id] = {
        objectKey: node.objectKey,
        updatedAt: node.updatedAt.getTime(),
      };
  // Preload texfolia.toml, which says which file is the main one, and the main
  // file. Other files load on demand.
  const paths = projectPaths(result.nodes);
  const textNode = (id: string | undefined) =>
    result.nodes.find((node) => node.id === id && node.kind === "text");
  const configNode = result.nodes.find(
    (node) => node.kind === "text" && paths.get(node.id) === CONFIG_FILENAME,
  );
  const sourceContents: Record<string, string> = {};
  const preload = async (node: (typeof result.nodes)[number]) => {
    if (!node.objectKey) sourceContents[node.id] = "";
    else if (bucket) {
      const object = await bucket.get(node.objectKey);
      if (!object) throw new Error("Saved source is missing from storage");
      sourceContents[node.id] = await object.text();
    }
  };
  if (configNode) await preload(configNode);
  const config =
    configNode && sourceContents[configNode.id] !== undefined
      ? parseConfig(sourceContents[configNode.id]!).config
      : undefined;
  const main = projectMainFile(paths, projectSettings(config).mainFile);
  const mainNode = textNode(main?.id);
  if (mainNode) await preload(mainNode);
  return {
    ...result,
    nodes: result.nodes.map(({ id, projectId, parentId, name, kind }) => ({
      id,
      projectId,
      parentId,
      name,
      kind,
    })),
    ...permissions,
    sourceVersions,
    sourceContents,
    ...extras,
  };
}
