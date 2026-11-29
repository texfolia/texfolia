import type { Db } from "@texfolia/db";
import { project, projectNode } from "@texfolia/db/schema";
import { and, eq } from "drizzle-orm";
import * as v from "valibot";

import {
  invalidateSourceBuild,
  notifyProjectMetadataChanged,
} from "#/lib/builds/client";
import {
  checkProjectQuota,
  commitSources,
  prepareSource,
  type SourceBucket,
} from "#/lib/storage/server";

import { lockProject, type ProjectTransaction } from "./access";
import { movedMainFile } from "./main-file";
import {
  newProjectNodePath,
  projectNodePaths,
  renamedProjectNodes,
} from "./paths";
import { createNodeSchema, renameNodeSchema } from "./project.schema";

export async function createProjectNode({
  db,
  ownerId,
  data,
  bucket,
}: {
  db: Db;
  ownerId: string;
  data: v.InferOutput<typeof createNodeSchema>;
  bucket?: SourceBucket;
}) {
  data = v.parse(createNodeSchema, data);
  const { content, ...metadata } = data;
  const { projectId, kind } = data;
  const check = async (tx: ProjectTransaction) => {
    await lockProject({ tx, projectId, userId: ownerId });
    const nodes = await tx.query.projectNode.findMany({
      where: { projectId, deletedAt: { isNull: true } },
    });
    newProjectNodePath(nodes, data.parentId, data.name);
  };
  const insert = async (
    tx: ProjectTransaction,
    stored: { objectKey: string | null; sizeBytes: bigint },
  ) => {
    await check(tx);
    const [node] = await tx
      .insert(projectNode)
      .values({ ...metadata, ...stored })
      .returning({
        id: projectNode.id,
        projectId: projectNode.projectId,
        parentId: projectNode.parentId,
        name: projectNode.name,
        kind: projectNode.kind,
        updatedAt: projectNode.updatedAt,
      });
    if (!node) throw new Error("Failed to create file");
    await tx
      .update(project)
      .set({ updatedAt: new Date() })
      .where(eq(project.id, projectId));
    return {
      ...node,
      sourceVersion: {
        objectKey: stored.objectKey,
        updatedAt: node.updatedAt.getTime(),
      },
    };
  };
  let created: Awaited<ReturnType<typeof insert>>;
  if (content === undefined || kind === "folder") {
    created = await db.transaction((tx) =>
      insert(tx, { objectKey: null, sizeBytes: 0n }),
    );
  } else {
    if (!bucket) throw new Error("Source storage unavailable");
    const upload = await prepareSource(projectId, { content, kind });
    const { objectKey, sizeBytes } = upload;
    created = await commitSources({
      db,
      bucket,
      projectId,
      uploads: [upload],
      run: async (tx) => {
        const node = await insert(tx, { objectKey, sizeBytes });
        await checkProjectQuota(tx, projectId, {
          previousSize: 0n,
          sizeBytes: 0n,
        });
        return node;
      },
    });
  }
  await Promise.all([
    invalidateSourceBuild(created.projectId),
    notifyProjectMetadataChanged(created.projectId),
  ]);
  return created;
}

export async function renameProjectNode({
  db,
  userId,
  data,
}: {
  db: Db;
  userId: string;
  data: v.InferOutput<typeof renameNodeSchema>;
}) {
  data = v.parse(renameNodeSchema, data);
  await db.transaction(async (tx) => {
    const found = await lockProject({ tx, projectId: data.projectId, userId });
    const nodes = await tx.query.projectNode.findMany({
      where: { projectId: data.projectId, deletedAt: { isNull: true } },
    });
    const renamed = renamedProjectNodes(
      nodes,
      data.nodeId,
      data.name,
      data.parentId,
    );
    await tx
      .update(projectNode)
      .set({ name: data.name, parentId: data.parentId, updatedAt: new Date() })
      .where(
        and(
          eq(projectNode.id, data.nodeId),
          eq(projectNode.projectId, data.projectId),
        ),
      );
    await tx
      .update(project)
      .set({
        updatedAt: new Date(),
        mainFile: movedMainFile(
          found.mainFile,
          projectNodePaths(nodes),
          projectNodePaths(renamed),
        ),
      })
      .where(eq(project.id, data.projectId));
  });
  await Promise.all([
    invalidateSourceBuild(data.projectId),
    notifyProjectMetadataChanged(data.projectId),
  ]);
}
