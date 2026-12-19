import { eq } from "drizzle-orm";
import type * as v from "valibot";

import type { Db } from "~/db";
import { project, projectNode } from "~/db/schema";
import {
  invalidateSourceBuild,
  notifyProjectMetadataChanged,
} from "~/lib/builds/client";
import { decodeSource, type saveSourceSchema } from "~/lib/source-files";

import { lockProject } from "../src/data/project-access";
import {
  checkProjectQuota,
  commitSources,
  prepareSourceBytes,
  retireSources,
  type SourceBucket,
} from "../src/data/source-storage.server";

/**
 * Replaces a file's bytes straight from the storage primitives, outside the
 * collaboration room. The app no longer writes this way (text goes through the
 * room, binaries through uploads); the storage suites use it to drive quota,
 * stale-write, R2-failure and collection checks.
 */
export async function saveProjectSource({
  db,
  bucket,
  userId,
  data,
}: {
  db: Db;
  bucket: SourceBucket;
  userId: string;
  data: v.InferOutput<typeof saveSourceSchema>;
}) {
  const { projectId } = data;
  const bytes = decodeSource(data.content);
  const upload = await prepareSourceBytes(projectId, bytes);
  const { objectKey, sizeBytes } = upload;
  const version = await commitSources({
    db,
    bucket,
    projectId,
    uploads: [upload],
    run: async (tx) => {
      const locked = await lockProject({ tx, projectId, userId });
      const node = await tx.query.projectNode.findFirst({
        where: {
          id: data.nodeId,
          projectId,
          deletedAt: { isNull: true },
        },
      });
      if (!node || node.kind === "folder") throw new Error("File not found");
      if (node.objectKey !== data.expectedObjectKey)
        throw new Error(
          "File changed on the server. Reopen the project before recovering your local draft.",
        );
      if (node.kind === "text")
        new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(
          bytes,
        );
      await checkProjectQuota(tx, locked, {
        previousSize: node.sizeBytes,
        sizeBytes,
      });
      if (node.objectKey !== objectKey)
        await retireSources(tx, projectId, [node.objectKey]);
      const updatedAt = new Date();
      await tx
        .update(projectNode)
        .set({ objectKey, sizeBytes, updatedAt })
        .where(eq(projectNode.id, node.id));
      await tx
        .update(project)
        .set({ updatedAt })
        .where(eq(project.id, projectId));
      return { objectKey, updatedAt: updatedAt.getTime() };
    },
  });
  await Promise.all([
    invalidateSourceBuild(projectId),
    notifyProjectMetadataChanged(projectId),
  ]);
  return version;
}
