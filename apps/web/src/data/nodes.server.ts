import { and, eq } from "drizzle-orm";
import * as v from "valibot";

import { ownerScope, trackStorageChange } from "~/data/prepaid.server";
import {
  checkProjectFileCount,
  checkProjectQuota,
  commitSources,
  prepareSource,
  type SourceBucket,
} from "~/data/source-storage.server";
import type { Db } from "~/db";
import { project, projectNode } from "~/db/schema";
import {
  invalidateSourceBuild,
  notifyProjectMetadataChanged,
} from "~/lib/builds/client";
import {
  newProjectNodePath,
  projectNodePaths,
  renamedProjectNodes,
} from "~/lib/projects/paths";
import {
  createNodeSchema,
  renameNodeSchema,
} from "~/lib/projects/project.schema";
import { assertSourcePath } from "~/lib/source-files";

import { lockProject, type ProjectTransaction } from "./project-access";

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
    const locked = await lockProject({ tx, projectId, userId: ownerId });
    const nodes = await tx.query.projectNode.findMany({
      where: { projectId, deletedAt: { isNull: true } },
    });
    newProjectNodePath(nodes, data.parentId, data.name);
    if (kind !== "folder") {
      const files = nodes.filter((node) => node.kind !== "folder").length;
      checkProjectFileCount(files + 1, files);
    }
    return locked;
  };
  const insert = async (
    tx: ProjectTransaction,
    stored: { objectKey: string | null; sizeBytes: bigint },
  ) => {
    const locked = await check(tx);
    await checkProjectQuota(tx, locked, {
      previousSize: 0n,
      sizeBytes: stored.sizeBytes,
    });
    if (stored.sizeBytes > 0n) await trackStorageChange(tx, ownerScope(locked));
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
      run: (tx) => insert(tx, { objectKey, sizeBytes }),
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
    await lockProject({ tx, projectId: data.projectId, userId });
    const nodes = await tx.query.projectNode.findMany({
      where: { projectId: data.projectId, deletedAt: { isNull: true } },
    });
    // Throws when the new name or place isn't allowed.
    renamedProjectNodes(nodes, data.nodeId, data.name, data.parentId);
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
      .set({ updatedAt: new Date() })
      .where(eq(project.id, data.projectId));
  });
  await Promise.all([
    invalidateSourceBuild(data.projectId),
    notifyProjectMetadataChanged(data.projectId),
  ]);
}

type StoredNode = typeof projectNode.$inferSelect;

export function indexProjectFileTree(nodes: StoredNode[]) {
  const root = nodes.find(
    (node) => node.parentId === null && node.kind === "folder",
  );
  if (!root) throw new Error("Project root not found");
  const nodesById = new Map(nodes.map((node) => [node.id, node]));
  const byPath = new Map<string, StoredNode>();
  for (const [id, path] of projectNodePaths(nodes)) {
    const node = nodesById.get(id);
    if (node?.parentId) byPath.set(path.toLowerCase(), node);
  }
  return { root, byPath };
}

export async function ensureProjectFileParent({
  db,
  projectId,
  userId,
  path,
  tree: { root, byPath },
  signal,
}: {
  db: Db;
  projectId: string;
  userId: string;
  path: string;
  tree: ReturnType<typeof indexProjectFileTree>;
  signal?: AbortSignal;
}) {
  assertSourcePath(path);
  const segments = path.split("/");
  const name = segments.pop() ?? "";
  let parentId = root.id;
  let folderPath = "";
  for (const segment of segments) {
    folderPath = folderPath ? `${folderPath}/${segment}` : segment;
    const key = folderPath.toLowerCase();
    const existing = byPath.get(key);
    if (existing && existing.kind !== "folder")
      throw new Error(`${folderPath} is a file, not a folder`);
    if (existing) {
      parentId = existing.id;
      continue;
    }
    signal?.throwIfAborted();
    const created = await createProjectNode({
      db,
      ownerId: userId,
      data: {
        id: crypto.randomUUID(),
        projectId,
        parentId,
        name: segment,
        kind: "folder",
      },
    });
    byPath.set(key, {
      ...root,
      id: created.id,
      parentId,
      name: created.name,
      objectKey: null,
      sizeBytes: 0n,
    });
    parentId = created.id;
  }
  return { parentId, name };
}
