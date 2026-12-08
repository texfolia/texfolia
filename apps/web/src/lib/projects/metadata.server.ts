import type { Db } from "@texfolia/db";
import { projectGit, type projectNode } from "@texfolia/db/schema";
import { eq } from "drizzle-orm";

import { commentsVersion } from "#/lib/comments/project-comments.server";

import { lockProject, type ProjectTransaction, shareLinkIdOf } from "./access";

export async function gitState(tx: ProjectTransaction | Db, projectId: string) {
  const [linked] = await tx
    .select({
      objectKey: projectGit.objectKey,
      branch: projectGit.branch,
    })
    .from(projectGit)
    .where(eq(projectGit.projectId, projectId));
  return {
    gitVersion: linked?.objectKey ?? "",
    gitBranch: linked?.branch ?? null,
  };
}

export async function gitVersion(
  tx: ProjectTransaction | Db,
  projectId: string,
) {
  return (await gitState(tx, projectId)).gitVersion;
}

export function liveNodes(tx: ProjectTransaction | Db, projectId: string) {
  return tx.query.projectNode.findMany({
    where: { projectId, deletedAt: { isNull: true } },
  });
}

export function metadataOf(
  rows: (typeof projectNode.$inferSelect)[],
  { canWrite, canComment }: { canWrite: boolean; canComment: boolean },
) {
  return {
    nodes: rows.map(({ id, projectId, parentId, name, kind }) => ({
      id,
      projectId,
      parentId,
      name,
      kind,
    })),
    sourceVersions: Object.fromEntries(
      rows
        .filter((node) => node.kind !== "folder")
        .map((node) => [
          node.id,
          { objectKey: node.objectKey, updatedAt: node.updatedAt.getTime() },
        ]),
    ),
    canWrite,
    canComment,
  };
}

/** The file tree and permissions, read under the project's share lock. */
export async function readProjectMetadata({
  tx,
  projectId,
  userId,
}: {
  tx: ProjectTransaction;
  projectId: string;
  userId: string;
}) {
  const access = await lockProject({
    tx,
    projectId,
    userId,
    access: "read",
  });
  return metadataOf(await liveNodes(tx, projectId), access);
}

/**
 * What a workspace polls to notice changes. It only reads, so it takes no
 * locks and opens no transaction: an editor's save holds the project row lock
 * every few seconds, and polls must not queue behind it. Once access is
 * checked, the reads run in parallel.
 */
export async function getProjectMetadata({
  db,
  projectId,
  userId,
}: {
  db: Db;
  projectId: string;
  userId: string;
}) {
  const access = await lockProject({
    tx: db,
    projectId,
    userId,
    access: "read",
    lock: "none",
  });
  const signedIn = shareLinkIdOf(userId) === null;
  const [rows, comments, git] = await Promise.all([
    liveNodes(db, projectId),
    signedIn ? commentsVersion(db, projectId, access.canComment) : undefined,
    signedIn ? gitVersion(db, projectId) : undefined,
  ]);
  return {
    ...metadataOf(rows, access),
    commentsVersion: comments,
    gitVersion: git,
  };
}
