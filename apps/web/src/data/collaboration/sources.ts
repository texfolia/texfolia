import { and, eq, inArray, isNull } from "drizzle-orm";

import { ownerScope, trackStorageChange } from "~/data/billing/prepaid.server";
import { lockProject, type ProjectTransaction } from "~/data/projects/access";
import {
  checkProjectQuota,
  retireSources,
  type SourceBucket,
  type SourceUpload,
  storeSource,
} from "~/data/storage/server";
import type { Db } from "~/db";
import { project, collaborationRoom, projectNode } from "~/db/schema";

async function withCollaborationAccess<T>(
  db: Db,
  projectId: string,
  userId: string,
  options: { register?: boolean } | undefined,
  resolve: (
    tx: ProjectTransaction,
    access: { canWrite: boolean; guest: boolean },
  ) => Promise<T>,
) {
  return db.transaction(async (tx) => {
    const access = await lockProject({ tx, projectId, userId, access: "read" });
    const result = await resolve(tx, access);
    if (options?.register) await registerCollaborationRoom(tx, projectId);
    return result;
  });
}

export function projectCollaborationAccess(
  db: Db,
  projectId: string,
  userId: string,
  options?: { register?: boolean },
) {
  return withCollaborationAccess(
    db,
    projectId,
    userId,
    options,
    async (_, a) => ({
      canWrite: a.canWrite,
    }),
  );
}

export function collaborationAccess(
  db: Db,
  projectId: string,
  nodeId: string,
  userId: string,
  options?: { register?: boolean },
) {
  return withCollaborationAccess(
    db,
    projectId,
    userId,
    options,
    async (tx, { canWrite }) => {
      const node = await tx.query.projectNode.findFirst({
        where: {
          id: nodeId,
          projectId,
          kind: "text",
          deletedAt: { isNull: true },
        },
      });
      if (!node) throw new Error("File not found");
      return { node, canWrite };
    },
  );
}

export type SourceNode = { objectKey: string | null; updatedAt: Date };

// The live text files among `nodeIds`, by id; missing ones are absent.
export async function sourceNodes(
  db: Db,
  projectId: string,
  nodeIds: readonly string[],
): Promise<Map<string, SourceNode>> {
  const nodes = await db
    .select({
      id: projectNode.id,
      objectKey: projectNode.objectKey,
      updatedAt: projectNode.updatedAt,
    })
    .from(projectNode)
    .innerJoin(project, eq(project.id, projectNode.projectId))
    .where(
      and(
        inArray(projectNode.id, [...nodeIds]),
        eq(projectNode.projectId, projectId),
        eq(projectNode.kind, "text"),
        isNull(projectNode.deletedAt),
        isNull(project.deletedAt),
      ),
    );
  return new Map(nodes.map(({ id, ...node }) => [id, node]));
}

export async function persistMergedSource(options: {
  withDb: <T>(operation: (db: Db) => Promise<T>) => Promise<T>;
  bucket: SourceBucket;
  projectId: string;
  nodeId: string;
  expectedObjectKeys: readonly (string | null)[];
  upload: SourceUpload;
}) {
  const { withDb, bucket, projectId, nodeId, expectedObjectKeys, upload } =
    options;
  const { objectKey, sizeBytes } = upload;
  return withDb(async (db) => {
    if (!upload.stored) {
      const bytes =
        typeof upload.bytes === "function"
          ? await upload.bytes()
          : upload.bytes;
      await storeSource({ db, bucket }, { projectId, objectKey, bytes });
    }
    return db.transaction(async (tx) => {
      const [live] = await tx
        .select({
          id: project.id,
          ownerId: project.ownerId,
          organizationId: project.organizationId,
        })
        .from(project)
        .where(eq(project.id, projectId))
        .for("update");
      const node =
        live &&
        (await tx.query.projectNode.findFirst({
          where: {
            id: nodeId,
            projectId,
            kind: "text",
            deletedAt: { isNull: true },
          },
        }));
      if (!node) return null;
      await checkProjectQuota(tx, live, {
        previousSize: node.sizeBytes,
        sizeBytes,
      });
      if (
        node.objectKey !== objectKey &&
        !expectedObjectKeys.includes(node.objectKey)
      )
        throw new Error(
          "Source changed outside collaboration. Reopen the project before saving.",
        );
      if (node.objectKey !== objectKey)
        await retireSources(tx, projectId, [node.objectKey]);
      if (node.sizeBytes !== sizeBytes)
        await trackStorageChange(tx, ownerScope(live));
      const updatedAt = new Date();
      await tx
        .update(projectNode)
        .set({ objectKey, sizeBytes, updatedAt })
        .where(eq(projectNode.id, nodeId));
      await tx
        .update(project)
        .set({ updatedAt })
        .where(eq(project.id, projectId));
      return { objectKey, updatedAt: updatedAt.getTime() };
    });
  });
}

export async function registerCollaborationRoom(
  tx: ProjectTransaction,
  projectId: string,
) {
  await tx
    .insert(collaborationRoom)
    .values({ projectId })
    .onConflictDoNothing();
}

export function readRoomSources(db: Db, projectId: string) {
  return db
    .select({
      id: projectNode.id,
      objectKey: projectNode.objectKey,
      updatedAt: projectNode.updatedAt,
      pendingCleanupAt: collaborationRoom.pendingCleanupAt,
    })
    .from(project)
    .leftJoin(
      projectNode,
      and(
        eq(project.id, projectNode.projectId),
        isNull(projectNode.deletedAt),
        eq(projectNode.kind, "text"),
      ),
    )
    .leftJoin(collaborationRoom, eq(collaborationRoom.projectId, project.id))
    .where(eq(project.id, projectId));
}

export function clearPendingCleanup(
  db: Db,
  projectId: string,
  pendingCleanupAt: Date,
) {
  return db
    .update(collaborationRoom)
    .set({ pendingCleanupAt: null })
    .where(
      and(
        eq(collaborationRoom.projectId, projectId),
        eq(collaborationRoom.pendingCleanupAt, pendingCleanupAt),
      ),
    );
}
