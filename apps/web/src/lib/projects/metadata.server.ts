import type { Db } from "@texfolia/db";
import { projectGit } from "@texfolia/db/schema";
import { eq } from "drizzle-orm";

import { commentsVersion } from "#/lib/comments/project-comments.server";

import { lockProject, type ProjectTransaction, shareLinkIdOf } from "./access";

export async function gitVersion(tx: ProjectTransaction, projectId: string) {
  const [linked] = await tx
    .select({ objectKey: projectGit.objectKey })
    .from(projectGit)
    .where(eq(projectGit.projectId, projectId));
  return linked?.objectKey ?? "";
}

export async function readProjectMetadata({
  tx,
  projectId,
  userId,
}: {
  tx: ProjectTransaction;
  projectId: string;
  userId: string;
}) {
  const { canWrite, canComment, mainFile } = await lockProject({
    tx,
    projectId,
    userId,
    access: "read",
  });
  const rows = await tx.query.projectNode.findMany({
    where: { projectId, deletedAt: { isNull: true } },
  });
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
    mainFile,
  };
}

export function getProjectMetadata({
  db,
  ...options
}: {
  db: Db;
  projectId: string;
  userId: string;
}) {
  return db.transaction(async (tx) => {
    const metadata = await readProjectMetadata({ tx, ...options });
    const signedIn = shareLinkIdOf(options.userId) === null;
    return {
      ...metadata,
      commentsVersion: signedIn
        ? await commentsVersion(tx, options.projectId, metadata.canComment)
        : undefined,
      gitVersion: signedIn
        ? await gitVersion(tx, options.projectId)
        : undefined,
    };
  });
}
