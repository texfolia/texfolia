import type { Db } from "@texfolia/db";
import { project, projectNode, user } from "@texfolia/db/schema";
import { eq } from "drizzle-orm";

import { projectPlan } from "#/lib/billing/entitlements";
import { trackStorageChange } from "#/lib/billing/prepaid.server";
import { mapLimit } from "#/lib/map-limit";
import {
  checkProjectFileCount,
  checkSourceFileSize,
  checkSourceProjectSize,
  copySource,
  type SourceBucket,
  sourceConcurrency,
} from "#/lib/storage/server";

import { availableProjectName, lockProject } from "./access";

// Copies a readable project's saved sources, main document, formatting, and
// spelling settings into a new personal project. Collaborators, share links, comments, chats,
// tags, the Git remote, and builds stay with the original.
export async function duplicateProject({
  db,
  bucket,
  userId,
  projectId,
}: {
  db: Db;
  bucket: SourceBucket;
  userId: string;
  projectId: string;
}) {
  const { source, nodes } = await db.transaction(async (tx) => {
    const [owner] = await tx
      .select({ id: user.id })
      .from(user)
      .where(eq(user.id, userId));
    if (!owner) throw new Error("Project not found");
    const source = await lockProject({ tx, projectId, userId, access: "read" });
    if (source.guest) throw new Error("Project not found");
    const nodes = await tx.query.projectNode.findMany({
      where: { projectId, deletedAt: { isNull: true } },
    });
    return { source, nodes };
  });
  checkProjectFileCount(nodes.filter((node) => node.kind !== "folder").length);
  const plan = await projectPlan(db, { ownerId: userId, organizationId: null });
  let total = 0n;
  for (const node of nodes) {
    checkSourceFileSize(plan, node.sizeBytes);
    total += node.sizeBytes;
  }
  checkSourceProjectSize(plan, total);
  const id = crypto.randomUUID();
  const sourceNodes = nodes.filter(
    (node): node is typeof node & { objectKey: string } =>
      node.objectKey !== null,
  );
  const copiedKeys: string[] = [];
  let keys: Map<string, string>;
  try {
    keys = new Map(
      await mapLimit(sourceNodes, sourceConcurrency, async (node) => {
        const key = await copySource({
          bucket,
          from: node.objectKey,
          to: `projects/${id}/sources`,
          sizeBytes: Number(node.sizeBytes),
        });
        copiedKeys.push(key);
        return [node.id, key] as const;
      }),
    );
  } catch (error) {
    if (copiedKeys.length)
      await bucket.delete(copiedKeys).catch((deleteError: unknown) => {
        console.error("Failed to clean up aborted project duplicate", {
          projectId: id,
          count: copiedKeys.length,
          error: deleteError,
        });
      });
    throw error;
  }
  const ids = new Map(nodes.map((node) => [node.id, crypto.randomUUID()]));
  const copies = nodes.map((node) => {
    const copyId = ids.get(node.id);
    const parentId = node.parentId ? ids.get(node.parentId) : null;
    if (!copyId || parentId === undefined)
      throw new Error("Invalid project tree");
    return {
      id: copyId,
      projectId: id,
      parentId,
      name: node.name,
      kind: node.kind,
      objectKey: node.objectKey ? keys.get(node.id) : null,
      sizeBytes: node.sizeBytes,
    };
  });
  try {
    return await db.transaction(async (tx) => {
      // Every name allocation locks the owner's row first.
      await tx
        .select({ id: user.id })
        .from(user)
        .where(eq(user.id, userId))
        .for("update");
      const name = await availableProjectName(
        tx,
        { ownerId: userId },
        `${source.name} copy`,
      );
      await tx.insert(project).values({
        id,
        ownerId: userId,
        name,
      });
      if (copies.length) {
        await trackStorageChange(tx, {
          referenceId: userId,
          organization: false,
        });
        await tx.insert(projectNode).values(copies);
      }
      return { id, name };
    });
  } catch (error) {
    if (copiedKeys.length)
      await bucket.delete(copiedKeys).catch((deleteError: unknown) => {
        console.error("Failed to clean up rolled-back project duplicate", {
          projectId: id,
          count: copiedKeys.length,
          error: deleteError,
        });
      });
    throw error;
  }
}
