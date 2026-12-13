import { CONFIG_FILENAME } from "@texfolia/latex";
import { parseConfig } from "@texfolia/lint";
import { and, eq, inArray, sql } from "drizzle-orm";
import type * as v from "valibot";

import type { Db } from "#/db";
import {
  project,
  projectNode,
  projectTag,
  tag,
  teamMember,
  user,
} from "#/db/schema";
import { hasAiEntitlement } from "#/features/billing/entitlements";
import type { BuildSnapshot } from "#/features/builds/build-schema";
import { commentsVersion } from "#/features/collaboration/comments/project-comments.server";
import { isOrgAdmin } from "#/lib/auth/organization-roles";
import { weakEtag } from "#/lib/etag";
import type { SourceBucket } from "#/lib/storage/server";

import { accessibleProjectIds, lockProject } from "./access";
import { projectMainFile } from "./main-file";
import { projectMetadataHash } from "./metadata";
import { gitState, liveNodes, metadataOf } from "./metadata.server";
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

// Live projects the viewer may open; see `accessibleProjectIds`.
type ProjectFilter = Extract<
  NonNullable<Parameters<Db["query"]["project"]["findMany"]>[0]>["where"],
  object
>;

export function accessibleProjects(userId: string): ProjectFilter {
  return {
    deletedAt: { isNull: true },
    RAW: (t) => sql`${t.id} in (${accessibleProjectIds(userId)})`,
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

export async function getRecentProjects({
  db,
  userId,
  limit,
}: {
  db: Db;
  userId: string;
  limit: number;
}) {
  return db.query.project.findMany({
    columns: { id: true, name: true },
    where: accessibleProjects(userId),
    orderBy: { updatedAt: "desc", id: "desc" },
    limit,
  });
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
      // A personal project lists its collaborators as its people. An
      // organization's members replace them, so there only the viewer's own
      // grant matters.
      collaborators: {
        where: {
          OR: [{ userId }, { project: { organizationId: { isNull: true } } }],
        },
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
        where: {
          RAW: (t) =>
            sql`${t.teamId} in (select ${teamMember.teamId} from ${teamMember} where ${teamMember.userId} = ${userId})`,
        },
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
    projects: page.map(
      ({ tags, shareGrants, teams, collaborators, ...row }) => {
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
              ...collaborators.flatMap((person) =>
                person.user ? [{ ...person.user, role: person.role }] : [],
              ),
            ] satisfies Person[]),
          ...projectPermissions(
            viewerRole(
              { ...row, collaborators, shareGrants, teams },
              organization,
              userId,
            ),
          ),
          canManage:
            row.ownerId === userId ||
            (organization?.viewerRole !== undefined &&
              isOrgAdmin(organization.viewerRole)),
        };
      },
    ),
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
  openState,
}: ProjectOwner & {
  projectId: string;
  bucket?: SourceBucket;
  /**
   * Reads the metadata events version and latest build snapshot from the
   * project's coordinator in parallel with access checking, so opening skips
   * its first metadata request and knows the compiled PDF URL immediately.
   */
  openState?: (
    projectId: string,
  ) => Promise<{ eventsVersion: number; build: BuildSnapshot } | undefined>;
}) {
  // Start the BUILDS coordinator RPC in parallel with lockProject; if access is
  // denied lockProject throws and the result is discarded. Reading before
  // liveNodes guarantees any change those reads miss has a newer eventsVersion.
  const openStatePromise = openState?.(projectId).catch(() => undefined);
  // Reads without locks, like the metadata a workspace polls: a save holds
  // the project row lock every few seconds, and opening must not queue behind
  // it. A change these reads miss bumps the events version read first.
  const {
    role,
    canWrite,
    canComment,
    // Signed-in readers are never share-link guests, and org membership is
    // only needed by server-side billing checks.
    guest: _guest,
    organizationMember: _organizationMember,
    ...found
  } = await lockProject({
    tx: db,
    projectId,
    userId: ownerId,
    access: "read",
    lock: "none",
  });
  const openedState = await openStatePromise;
  const [rows, comments, git, assistantAvailable] = await Promise.all([
    liveNodes(db, projectId),
    commentsVersion(db, projectId, canComment),
    gitState(db, projectId),
    hasAiEntitlement(db, ownerId, found.organizationId),
  ]);
  const metadata = {
    ...metadataOf(rows, { canWrite, canComment }),
    commentsVersion: comments,
    gitVersion: git.gitVersion,
  };
  // Preload texfolia.toml, which says which file is the main one, and the main
  // file, at the same time: the main file is the one the project row cached
  // for this version of the config, else the default one. Only a stale cache
  // that guessed wrong costs a second, serial read. Other files load on demand.
  const paths = projectPaths(rows);
  const textNode = (id: string | undefined) =>
    rows.find((node) => node.id === id && node.kind === "text");
  const configNode = rows.find(
    (node) => node.kind === "text" && paths.get(node.id) === CONFIG_FILENAME,
  );
  const read = async (node: (typeof rows)[number]) => {
    if (!node.objectKey) return "";
    if (!bucket) return undefined;
    const object = await bucket.get(node.objectKey);
    // Preloading only saves a request, so a missing object leaves the file to
    // load on demand, where it fails alone instead of failing the whole page.
    if (!object) {
      console.error("Saved source is missing from storage", {
        projectId,
        nodeId: node.id,
      });
      return undefined;
    }
    return object.text();
  };
  const sourceContents: Record<string, string> = {};
  const preload = async (node: (typeof rows)[number] | undefined) => {
    if (!node || Object.hasOwn(sourceContents, node.id)) return;
    const text = await read(node);
    if (text !== undefined) sourceContents[node.id] = text;
  };
  const configKey = configNode?.objectKey ?? null;
  const cached = configKey !== null && found.engineConfigKey === configKey;
  const guessedMain = textNode(
    projectMainFile(paths, cached ? found.mainFile : null)?.id,
  );
  await Promise.all([preload(configNode), preload(guessedMain)]);
  const configText = configNode ? sourceContents[configNode.id] : undefined;
  const parsedConfig =
    configText !== undefined
      ? parseConfig(configText, CONFIG_FILENAME)
      : undefined;
  const settings = projectSettings(parsedConfig?.config);
  await Promise.all([
    preload(textNode(projectMainFile(paths, settings.mainFile)?.id)),
    configKey !== null &&
    configText !== undefined &&
    (!cached ||
      found.mainFile !== settings.mainFile ||
      found.engine !== settings.engine)
      ? db
          .update(project)
          .set({
            engine: settings.engine,
            mainFile: settings.mainFile,
            engineConfigKey: configKey,
            // A cache fill is not activity: keep the dashboard order.
            updatedAt: sql`${project.updatedAt}`,
          })
          .where(eq(project.id, projectId))
          .catch((error: unknown) => {
            console.error("Failed to cache project settings", {
              projectId,
              error,
            });
          })
      : undefined,
  ]);
  return {
    ...found,
    nodes: metadata.nodes,
    role,
    canWrite,
    canComment,
    sourceVersions: metadata.sourceVersions,
    sourceContents,
    commentsVersion: comments,
    gitVersion: git.gitVersion,
    gitBranch: git.gitBranch,
    initialBuild: openedState?.build ?? null,
    initialConfig: parsedConfig?.config,
    assistantAvailable,
    // What the workspace's metadata requests would answer now, for opening.
    opened: openState
      ? {
          etag: weakEtag(await projectMetadataHash(metadata)),
          eventsVersion: openedState?.eventsVersion,
        }
      : undefined,
  };
}
