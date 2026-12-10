import type { Db } from "@texfolia/db";
import {
  project,
  projectCollaboration,
  projectNode,
} from "@texfolia/db/schema";
import { and, eq, inArray, isNull } from "drizzle-orm";

import { ownerScope, trackStorageChange } from "#/lib/billing/prepaid.server";
import { lockProject, type ProjectTransaction } from "#/lib/projects/access";
import {
  checkProjectQuota,
  retireSources,
  type SourceBucket,
  type SourceUpload,
  storeSource,
} from "#/lib/storage/server";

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
    if (options?.register)
      await tx
        .insert(projectCollaboration)
        .values({ projectId })
        .onConflictDoNothing();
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

export function scratchpadAccess(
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
    async (_, { canWrite, guest }) => {
      if (guest) throw new Error("File not found");
      return { canWrite };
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
  const cleanupUpload = () =>
    bucket.delete([objectKey]).catch((deleteError: unknown) => {
      console.error("Failed to clean up uncommitted source uploads", {
        projectId,
        count: 1,
        error: deleteError,
      });
    });
  if (!upload.stored) {
    const bytes =
      typeof upload.bytes === "function" ? await upload.bytes() : upload.bytes;
    await storeSource(bucket, { objectKey, bytes });
  }
  let committed: { objectKey: string; updatedAt: number } | null;
  try {
    committed = await withDb((db) =>
      db.transaction(async (tx) => {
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
      }),
    );
  } catch (error) {
    await cleanupUpload();
    throw error;
  }
  if (!committed) await cleanupUpload();
  return committed;
}
