import { and, eq, inArray } from "drizzle-orm";

import { ownerScope, trackStorageChange } from "~/data/billing/prepaid.server";
import {
  cleanupDeletedCollaboration,
  type CollaborationCleanup,
  collectCollaborationSources,
  requestCollaborationCleanup,
} from "~/data/collaboration/cleanup";
import { lockProject } from "~/data/projects/access";
import {
  collectSourceGarbage,
  retireSources,
  type SourceBucket,
} from "~/data/storage/server";
import type { Db } from "~/db";
import { project, projectNode } from "~/db/schema";
import {
  invalidateSourceBuild,
  notifyProjectMetadataChanged,
} from "~/lib/builds/client";

export async function deleteProjectNode({
  db,
  userId,
  projectId,
  nodeId,
  collaboration,
}: {
  db: Db;
  userId: string;
  projectId: string;
  nodeId: string;
  collaboration?: CollaborationCleanup;
}) {
  await db.transaction(async (tx) => {
    const locked = await lockProject({ tx, projectId, userId });
    const nodes = await tx.query.projectNode.findMany({
      where: { projectId, deletedAt: { isNull: true } },
    });
    const target = nodes.find((node) => node.id === nodeId);
    if (!target || target.parentId === null) throw new Error("File not found");
    const deleted = new Set([nodeId]);
    let previousSize = 0;
    while (previousSize !== deleted.size) {
      previousSize = deleted.size;
      for (const node of nodes)
        if (node.parentId && deleted.has(node.parentId)) deleted.add(node.id);
    }
    await retireSources(
      tx,
      projectId,
      nodes
        .filter((node) => deleted.has(node.id))
        .map((node) => node.objectKey),
    );
    await trackStorageChange(tx, ownerScope(locked));
    await tx
      .update(projectNode)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(
        and(
          eq(projectNode.projectId, projectId),
          inArray(projectNode.id, [...deleted]),
        ),
      );
    await requestCollaborationCleanup(tx, projectId);
    await tx
      .update(project)
      .set({ updatedAt: new Date() })
      .where(eq(project.id, projectId));
  });
  await cleanupDeletedCollaboration(collaboration, projectId);
  await Promise.all([
    invalidateSourceBuild(projectId),
    notifyProjectMetadataChanged(projectId),
  ]);
}

/**
 * The storage key of a file the user can read; null for an empty file. Keys
 * never change once written: new contents get a new key.
 */
export async function projectSourceKey({
  db,
  userId,
  projectId,
  nodeId,
}: {
  db: Db;
  userId: string;
  projectId: string;
  nodeId: string;
}) {
  // Read-only, so no transaction or locks: this never waits behind a save,
  // and both reads run at once. The node is used only once access passes.
  const [, node] = await Promise.all([
    lockProject({ tx: db, projectId, userId, access: "read", lock: "none" }),
    db.query.projectNode.findFirst({
      columns: { kind: true, objectKey: true },
      where: { id: nodeId, projectId, deletedAt: { isNull: true } },
    }),
  ]);
  if (!node || node.kind === "folder") throw new Error("File not found");
  return node.objectKey;
}

export async function readProjectSource({
  db,
  bucket,
  ...request
}: {
  db: Db;
  bucket: SourceBucket;
  userId: string;
  projectId: string;
  nodeId: string;
}) {
  const objectKey = await projectSourceKey({ db, ...request });
  if (!objectKey) return new Uint8Array();
  const object = await readSourceObject(bucket, objectKey);
  return new Uint8Array(await object.arrayBuffer());
}

// Deletes queued source objects, then orphaned collaboration sources.
export async function collectProjectSources({
  db,
  bucket,
  collaboration,
  retiredBefore,
}: {
  db: Db;
  bucket: SourceBucket;
  collaboration?: CollaborationCleanup;
  retiredBefore?: Date;
}) {
  // One failing must not hold up the other. They share a connection, so they
  // also take turns.
  const failures: unknown[] = [];
  for (const collect of [
    () => collectSourceGarbage({ db, bucket, retiredBefore }),
    () => collectCollaborationSources({ db, collaboration }),
  ])
    await collect().catch((error: unknown) => failures.push(error));
  if (failures.length)
    throw new AggregateError(failures, "Project source collection failed");
}

export async function readSourceObject(
  bucket: Pick<SourceBucket, "get">,
  objectKey: string,
  missingMessage = "Saved source is missing from storage",
) {
  const object = await bucket.get(objectKey);
  if (!object) throw new Error(missingMessage);
  return object;
}
