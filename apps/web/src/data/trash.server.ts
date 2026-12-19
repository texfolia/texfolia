import { and, eq, isNotNull, isNull, lte } from "drizzle-orm";

import {
  cleanupDeletedCollaboration,
  type CollaborationCleanup,
} from "~/data/collaboration-cleanup";
import { ownerScope, trackStorageChange } from "~/data/prepaid.server";
import { retireSources } from "~/data/source-storage.server";
import type { Db } from "~/db";
import { project, projectNode, user } from "~/db/schema";
import { isOrgAdmin } from "~/lib/auth/organization-roles";
import { buildsFor } from "~/lib/builds/client";
import { trashRetentionDays } from "~/lib/projects/project.schema";

import {
  availableProjectName,
  lockProject,
  type ProjectTransaction,
  requireProjectManager,
} from "./project-access";
import { invalidateProjectAccess, type LiveProjects } from "./project-live";

type ProjectRequest = { db: Db; userId: string; projectId: string };

const trashRetentionMs = trashRetentionDays * 24 * 60 * 60 * 1000;

export async function trashProject({
  db,
  userId,
  projectId,
  live,
}: ProjectRequest & { live?: LiveProjects }) {
  await db.transaction(async (tx) => {
    const found = await lockProject({ tx, projectId, userId });
    await requireProjectManager(tx, found, userId);
    await tx
      .update(project)
      .set({ deletedAt: new Date() })
      .where(eq(project.id, projectId));
  });
  await invalidateProjectAccess(live, projectId);
  try {
    await (await buildsFor(projectId)).clear(projectId);
  } catch (error) {
    // The coordinator's retention alarm also removes artifacts if immediate cleanup is unavailable.
    console.error("Trashed project build cleanup failed", { projectId, error });
  }
}

async function lockTrashedProject(
  tx: ProjectTransaction,
  { projectId, userId }: Omit<ProjectRequest, "db">,
) {
  const [found] = await tx
    .select()
    .from(project)
    .where(and(eq(project.id, projectId), isNotNull(project.deletedAt)))
    .for("update");
  if (!found) throw new Error("Project not found");
  await requireProjectManager(tx, found, userId);
  return found;
}

// Returns the project to its owner with its collaborators, share links,
// comments, and Git link. A taken personal name gets a numeric suffix.
export async function restoreProject({
  db,
  userId,
  projectId,
}: ProjectRequest) {
  return db.transaction(async (tx) => {
    // Lock the user before the project, as every name allocation does.
    await tx
      .select({ id: user.id })
      .from(user)
      .where(eq(user.id, userId))
      .for("update");
    const found = await lockTrashedProject(tx, { projectId, userId });
    const name = found.ownerId
      ? await availableProjectName(tx, { ownerId: found.ownerId }, found.name)
      : found.name;
    await tx
      .update(project)
      .set({ deletedAt: null, name })
      .where(eq(project.id, projectId));
    return { id: projectId, name };
  });
}

// Deletes the row, which cascades to everything stored with it, and queues the
// sources for collection.
async function removeProject(
  tx: ProjectTransaction,
  owner: { id: string; ownerId: string | null; organizationId: string | null },
) {
  const { id: projectId } = owner;
  const sources = await tx
    .select({ key: projectNode.objectKey })
    .from(projectNode)
    .where(
      and(eq(projectNode.projectId, projectId), isNull(projectNode.deletedAt)),
    );
  await retireSources(
    tx,
    projectId,
    sources.map((source) => source.key),
  );
  await trackStorageChange(tx, ownerScope(owner));
  await tx.delete(project).where(eq(project.id, projectId));
}

export async function deleteTrashedProject({
  db,
  userId,
  projectId,
  collaboration,
}: ProjectRequest & { collaboration?: CollaborationCleanup }) {
  await db.transaction(async (tx) => {
    const owner = await lockTrashedProject(tx, { projectId, userId });
    await removeProject(tx, owner);
  });
  await cleanupDeletedCollaboration(collaboration, projectId);
}

export async function deleteExpiredProjects({
  db,
  collaboration,
}: {
  db: Db;
  collaboration?: CollaborationCleanup;
}) {
  const expired = and(
    isNotNull(project.deletedAt),
    lte(project.deletedAt, new Date(Date.now() - trashRetentionMs)),
  );
  const candidates = await db
    .select({ id: project.id })
    .from(project)
    .where(expired);
  const deleted: string[] = [];
  for (const { id } of candidates)
    try {
      const removed = await db.transaction(async (tx) => {
        // The project may have been restored since it was listed.
        const [found] = await tx
          .select({
            id: project.id,
            ownerId: project.ownerId,
            organizationId: project.organizationId,
          })
          .from(project)
          .where(and(eq(project.id, id), expired))
          .for("update");
        if (found) await removeProject(tx, found);
        return Boolean(found);
      });
      if (removed) deleted.push(id);
    } catch (error) {
      console.error("Expired project deletion failed", {
        projectId: id,
        error,
      });
    }
  for (const projectId of deleted)
    await cleanupDeletedCollaboration(collaboration, projectId);
  return deleted;
}

// Trashed projects the viewer may restore or permanently delete, most recently
// trashed first.
export async function getTrashedProjects({
  db,
  userId,
}: {
  db: Db;
  userId: string;
}) {
  const rows = await db.query.project.findMany({
    columns: { id: true, name: true, deletedAt: true },
    with: {
      organization: {
        columns: { name: true },
        with: {
          members: { columns: { role: true }, where: { userId } },
        },
      },
    },
    where: {
      deletedAt: { isNotNull: true },
      OR: [
        { organizationId: { isNull: true }, ownerId: userId },
        { organization: { members: { userId } } },
      ],
    },
    orderBy: { deletedAt: "desc", id: "desc" },
  });
  return rows.flatMap(({ id, name, deletedAt, organization }) =>
    deletedAt &&
    (!organization ||
      organization.members.some((membership) => isOrgAdmin(membership.role)))
      ? [
          {
            id,
            name,
            organizationName: organization?.name ?? null,
            deletedAt,
            expiresAt: new Date(deletedAt.getTime() + trashRetentionMs),
          },
        ]
      : [],
  );
}
