import assert from "node:assert/strict";

import { eq, inArray } from "drizzle-orm";

import type { Db } from "~/db";
import { projectNode, subscription, user } from "~/db/schema";
import { mebibyte } from "~/lib/billing/plans";
import { encodeSource } from "~/lib/storage";

import { createProjectNode } from "../../src/data/projects/nodes.server";
import {
  createProject,
  getProjects,
} from "../../src/data/projects/projects.server";
import {
  createShareLink,
  redeemShareLink,
  revokeShareLink,
} from "../../src/data/sharing/project-share-links.server";
import { grantProjectAccess } from "../../src/data/sharing/project-sharing.server";
import {
  collectSourceGarbage,
  type SourceBucket,
} from "../../src/data/storage/server";

export async function checkPlanLimits(db: Db) {
  const ownerId = crypto.randomUUID();
  const people = Array.from({ length: 3 }, () => crypto.randomUUID());
  const [first, second, third] = people;
  assert(first && second && third);
  const ids = [ownerId, ...people];
  const subscriptionId = crypto.randomUUID();
  await db.insert(user).values(
    ids.map((id) => ({
      id,
      name: id,
      email: `${id}@example.com`,
      createdAt: new Date(),
      updatedAt: new Date(),
    })),
  );
  try {
    const { id: projectId } = await createProject({
      db,
      ownerId,
      data: { id: crypto.randomUUID(), name: "Plan limits" },
    });
    const root = await db.query.projectNode.findFirst({
      where: { projectId, kind: "folder" },
    });
    assert(root);
    const objects = new Set<string>();
    const bucket: SourceBucket = {
      async get() {
        throw new Error("Unexpected read");
      },
      async list() {
        throw new Error("Unexpected list");
      },
      async put(key) {
        objects.add(key);
        return {
          key,
          version: "",
          size: 0,
          etag: "",
          httpEtag: "",
          checksums: { toJSON: () => ({}) },
          uploaded: new Date(),
          storageClass: "Standard",
          writeHttpMetadata() {},
        };
      },
      async delete(keys) {
        for (const key of typeof keys === "string" ? [keys] : keys)
          objects.delete(key);
      },
    };
    // Rejected uploads are queued, and collection deletes them.
    const collect = () =>
      collectSourceGarbage({
        db,
        bucket,
        retiredBefore: new Date(Date.now() + 60_000),
      });
    const upload = (size: number) =>
      createProjectNode({
        db,
        bucket,
        ownerId,
        data: {
          id: crypto.randomUUID(),
          projectId,
          parentId: root.id,
          name: `${crypto.randomUUID()}.bin`,
          kind: "binary",
          content: encodeSource(new Uint8Array(size)),
        },
      });
    await assert.rejects(
      upload(5 * mebibyte + 1),
      /File exceeds 5 MiB.*Compare plans to upgrade/,
    );
    await collect();
    assert.equal(objects.size, 0);
    await db.insert(projectNode).values(
      Array.from({ length: 4 }, (_, i) => ({
        projectId,
        parentId: root.id,
        name: `Existing ${i}`,
        kind: "binary" as const,
        objectKey: `fixture/${i}`,
        sizeBytes: BigInt(5 * mebibyte),
      })),
    );
    const writes = await Promise.allSettled([
      upload(5 * mebibyte),
      upload(5 * mebibyte),
    ]);
    assert.equal(
      writes.filter((write) => write.status === "fulfilled").length,
      1,
    );
    const rejected = writes.find((write) => write.status === "rejected");
    assert.match(
      String(rejected?.reason),
      /Project exceeds 25 MiB.*Compare plans to upgrade/,
    );
    await collect();
    assert.equal(
      objects.size,
      1,
      "Rejected uploads remove their staged objects",
    );

    const grant = (id: string) =>
      grantProjectAccess({
        db,
        userId: ownerId,
        data: { projectId, role: "editor", email: `${id}@example.com` },
      });
    await grant(first);
    const { token, id: editLinkId } = await createShareLink({
      db,
      userId: ownerId,
      data: { projectId, role: "editor" },
    });
    const redeem = (userId: string) => redeemShareLink({ db, token, userId });
    assert.equal((await redeem(first))?.projectId, projectId);
    assert.equal((await redeem(second))?.projectId, projectId);
    await assert.rejects(
      grant(third),
      /limit of 2 collaborators.*Compare plans to upgrade/,
    );
    await assert.rejects(
      redeem(third),
      /limit of 2 collaborators.*Compare plans to upgrade/,
    );
    assert.equal((await redeem(second))?.projectId, projectId);

    await grantProjectAccess({
      db,
      userId: ownerId,
      data: { projectId, role: "viewer", email: `${first}@example.com` },
    });
    const viewLink = await createShareLink({
      db,
      userId: ownerId,
      data: { projectId, role: "viewer" },
    });
    await redeemShareLink({ db, token: viewLink.token, userId: second });
    const role = async (userId: string) =>
      (await getProjects({ db, userId })).projects.find(
        (row) => row.id === projectId,
      )?.role;
    const revoke = (linkId: string) =>
      revokeShareLink({ db, userId: ownerId, data: { projectId, linkId } });
    assert.equal(await role(first), "editor");
    assert.equal(await role(second), "editor");
    await revoke(editLinkId);
    assert.equal(await role(first), "viewer");
    assert.equal(await role(second), "viewer");
    await revoke(viewLink.id);
    assert.equal(await role(first), "viewer");
    assert.equal(await role(second), undefined);

    await db.insert(subscription).values({
      id: subscriptionId,
      referenceId: ownerId,
      plan: "pro",
      status: "active",
    });
    await upload(5 * mebibyte + 1);
    await grant(third);
  } finally {
    await db.delete(subscription).where(eq(subscription.id, subscriptionId));
    await db.delete(user).where(inArray(user.id, ids));
  }
}
