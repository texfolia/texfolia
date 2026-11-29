import type { Db } from "@texfolia/db";
import {
  project,
  projectCollaboration,
  projectNode,
} from "@texfolia/db/schema";
import { and, eq, isNull } from "drizzle-orm";

import { lockProject, type ProjectTransaction } from "#/lib/projects/access";
import {
  checkProjectQuota,
  commitSources,
  retireSources,
  type SourceBucket,
  type SourceUpload,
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

export async function sourceNode(
  db: Db,
  projectId: string,
  nodeId: string,
): Promise<SourceNode> {
  const [node] = await db
    .select({
      objectKey: projectNode.objectKey,
      updatedAt: projectNode.updatedAt,
    })
    .from(projectNode)
    .innerJoin(project, eq(project.id, projectNode.projectId))
    .where(
      and(
        eq(projectNode.id, nodeId),
        eq(projectNode.projectId, projectId),
        eq(projectNode.kind, "text"),
        isNull(projectNode.deletedAt),
        isNull(project.deletedAt),
      ),
    );
  if (!node) throw new Error("File not found");
  return node;
}

export async function persistMergedSource(options: {
  db: Db;
  bucket: SourceBucket;
  projectId: string;
  nodeId: string;
  expectedObjectKeys: readonly (string | null)[];
  upload: SourceUpload;
}) {
  const { db, bucket, projectId, nodeId, expectedObjectKeys, upload } = options;
  const { objectKey, sizeBytes } = upload;
  const readNode = (tx: Pick<Db, "query">) =>
    tx.query.projectNode.findFirst({
      where: {
        id: nodeId,
        projectId,
        kind: "text",
        deletedAt: { isNull: true },
      },
    });
  const found = await readNode(db);
  if (!found) return null;
  await checkProjectQuota(db, projectId, {
    previousSize: found.sizeBytes,
    sizeBytes,
  });
  return commitSources({
    db,
    bucket,
    projectId,
    uploads: [upload],
    run: async (tx) => {
      const [live] = await tx
        .select({ id: project.id })
        .from(project)
        .where(eq(project.id, projectId))
        .for("update");
      const node = live && (await readNode(tx));
      if (!node) {
        await retireSources(tx, projectId, [objectKey]);
        return null;
      }
      await checkProjectQuota(tx, projectId, {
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
    },
  });
}
