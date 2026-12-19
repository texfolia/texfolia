import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import {
  isProjectManager,
  type ProjectTransaction,
} from "~/data/project-access";
import type { SourceBucket } from "~/data/source-storage.server";
import type { Db } from "~/db";
import { project, projectNode } from "~/db/schema";

export async function readNodes(tx: ProjectTransaction, projectId: string) {
  return tx
    .select()
    .from(projectNode)
    .where(
      and(eq(projectNode.projectId, projectId), isNull(projectNode.deletedAt)),
    );
}

type GitLink = { url: string; objectKey: string; branch: string | null };

/** The project's linked remote, or null when it has none. */
export async function readLink(
  tx: Pick<Db, "select">,
  projectId: string,
): Promise<GitLink | null> {
  const [row] = await tx
    .select({
      url: project.gitUrl,
      objectKey: project.gitObjectKey,
      branch: project.gitBranch,
    })
    .from(project)
    .where(eq(project.id, projectId));
  return row?.url && row.objectKey
    ? { url: row.url, objectKey: row.objectKey, branch: row.branch }
    : null;
}

/** Links, updates, or (with null) unlinks the project's remote. */
export async function saveLink(
  tx: Pick<Db, "update">,
  projectId: string,
  link: GitLink | null,
) {
  await tx
    .update(project)
    .set({
      gitUrl: link?.url ?? null,
      gitObjectKey: link?.objectKey ?? null,
      gitBranch: link?.branch ?? null,
      // A Git change is not an edit; the project list keeps its order.
      updatedAt: sql`${project.updatedAt}`,
    })
    .where(eq(project.id, projectId));
}

export async function requireRemoteManager(
  tx: ProjectTransaction,
  found: { organizationId: string | null; ownerId: string | null },
  userId: string,
) {
  if (await isProjectManager(tx, found, userId)) return;
  throw new Error(
    found.organizationId
      ? "Only project owners and organization admins can link or unlink a remote."
      : "Only the project owner can link or unlink a remote.",
  );
}

// Long enough for any saved clone whose transaction has yet to commit.
const unreferencedMs = 60 * 60_000;

export async function collectGitObjects({
  db,
  bucket,
  uploadedBefore = new Date(Date.now() - unreferencedMs),
}: {
  db: Db;
  bucket: SourceBucket;
  uploadedBefore?: Date;
}) {
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix: "git/", cursor, limit: 1000 });
    const objects = page.objects.flatMap(({ key, uploaded }) => {
      const id = /^git\/([0-9a-f-]{36})\//.exec(key)?.[1];
      return id && uploaded <= uploadedBefore ? [{ id, key }] : [];
    });
    // Every save has a new key, so one that nothing refers to by now never will
    // be, and no lock is needed. A project in the trash keeps its clone, so it can
    // be restored.
    const kept = new Set(
      objects.length
        ? (
            await db
              .select({ objectKey: project.gitObjectKey })
              .from(project)
              .where(
                inArray(project.id, [...new Set(objects.map(({ id }) => id))]),
              )
          ).map((linked) => linked.objectKey)
        : [],
    );
    const garbage = objects.filter(({ key }) => !kept.has(key));
    if (garbage.length) await bucket.delete(garbage.map(({ key }) => key));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
}
