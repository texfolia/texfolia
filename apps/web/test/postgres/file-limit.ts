import assert from "node:assert/strict";

import { eq } from "drizzle-orm";

import type { Db } from "~/db";
import { projectNode, user } from "~/db/schema";
import {
  maxProjectFiles,
  projectFileLimitMessage,
} from "~/lib/projects/path-policy";

import { duplicateProject } from "../../src/data/projects/duplicate.server";
import { createProjectNode } from "../../src/data/projects/nodes.server";
import { createProject } from "../../src/data/projects/projects.server";
import type { SourceBucket } from "../../src/data/storage/server";

const unused: SourceBucket = {
  async get() {
    throw new Error("Unexpected read");
  },
  async list() {
    throw new Error("Unexpected list");
  },
  async put() {
    throw new Error("Unexpected write");
  },
  async delete() {},
};

/**
 * Projects stop at maxProjectFiles files: adding past it is refused before
 * anything compiles, while folders, and projects already over it, still work.
 */
export async function checkFileLimit(db: Db) {
  const ownerId = crypto.randomUUID();
  await db.insert(user).values({
    id: ownerId,
    name: ownerId,
    email: `${ownerId}@example.com`,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  try {
    const { id: projectId } = await createProject({
      db,
      ownerId,
      data: { id: crypto.randomUUID(), name: "File limit" },
    });
    const root = await db.query.projectNode.findFirst({
      where: { projectId, kind: "folder" },
    });
    assert(root);
    const files = async () =>
      (await db.query.projectNode.findMany({ where: { projectId } })).filter(
        (node) => node.kind !== "folder",
      ).length;
    // createProject saves main.tex; fill the rest with empty files.
    const fill = async (count: number) =>
      db.insert(projectNode).values(
        Array.from({ length: count }, () => ({
          projectId,
          parentId: root.id,
          name: `${crypto.randomUUID()}.tex`,
          kind: "text" as const,
          sizeBytes: 0n,
        })),
      );
    const create = (kind: "text" | "folder") =>
      createProjectNode({
        db,
        bucket: unused,
        ownerId,
        data: {
          id: crypto.randomUUID(),
          projectId,
          parentId: root.id,
          name:
            kind === "folder"
              ? crypto.randomUUID()
              : `${crypto.randomUUID()}.tex`,
          kind,
        },
      });
    await fill(maxProjectFiles - 2);
    assert.equal(await files(), maxProjectFiles - 1);
    // Two creates race for the last slot; the project lock lets one through.
    const raced = await Promise.allSettled([create("text"), create("text")]);
    assert.deepEqual(raced.map((result) => result.status).toSorted(), [
      "fulfilled",
      "rejected",
    ]);
    assert.equal(
      String(
        (
          raced.find(
            (result) => result.status === "rejected",
          ) as PromiseRejectedResult
        ).reason,
      ),
      `Error: ${projectFileLimitMessage}`,
    );
    assert.equal(await files(), maxProjectFiles);
    await create("folder");
    // A project at the limit copies.
    await duplicateProject({ db, bucket: unused, userId: ownerId, projectId });
    // A project already over the limit, as from before it, stays usable but
    // cannot grow or be copied.
    await fill(1);
    await assert.rejects(create("text"), { message: projectFileLimitMessage });
    await assert.rejects(
      duplicateProject({ db, bucket: unused, userId: ownerId, projectId }),
      { message: projectFileLimitMessage },
    );
    assert.equal(await files(), maxProjectFiles + 1);
  } finally {
    await db.delete(user).where(eq(user.id, ownerId));
  }
}
