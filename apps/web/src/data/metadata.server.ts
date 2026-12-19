import { eq } from "drizzle-orm";

import type { Db } from "~/db";
import { project, type projectNode } from "~/db/schema";
import type { ProjectRole } from "~/lib/projects/roles";

import {
  lockProject,
  type ProjectTransaction,
  shareLinkIdOf,
} from "./project-access";

export async function gitState(tx: ProjectTransaction | Db, projectId: string) {
  const [linked] = await tx
    .select({
      objectKey: project.gitObjectKey,
      branch: project.gitBranch,
    })
    .from(project)
    .where(eq(project.id, projectId));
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
  {
    role,
    canReview,
    canWrite,
  }: { role?: ProjectRole; canReview?: boolean; canWrite: boolean },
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
    role: role ?? (canWrite ? "editor" : "viewer"),
    canReview: canReview ?? canWrite,
    canWrite,
  };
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
  const [rows, git] = await Promise.all([
    liveNodes(db, projectId),
    signedIn ? gitState(db, projectId) : undefined,
  ]);
  return { ...metadataOf(rows, access), ...git };
}
