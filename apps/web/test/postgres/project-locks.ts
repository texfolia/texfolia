import assert from "node:assert/strict";

import { createDb, type Db } from "@texfolia/db";
import {
  member,
  organization,
  project,
  projectCollaborator,
  user,
} from "@texfolia/db/schema";
import { and, eq, inArray } from "drizzle-orm";

import { lockProject } from "../../src/lib/projects/access";
import { getProjectMetadata } from "../../src/lib/projects/metadata.server";
import { getProjects } from "../../src/lib/projects/projects.server";

// Settles with "waiting" if `promise` is still pending after `ms`.
function within<T>(promise: Promise<T>, ms: number) {
  return Promise.race([
    promise.then(
      (value) => ({ value }),
      (error: unknown) => ({ error }),
    ),
    new Promise<"waiting">((resolve) => setTimeout(resolve, ms, "waiting")),
  ]);
}

// Holds the project row lock, as a save or a revocation does, until `release`.
function holdProjectLock(db: Db, projectId: string, ownerId: string) {
  let release!: (
    work?: (
      tx: Parameters<Parameters<Db["transaction"]>[0]>[0],
    ) => Promise<unknown>,
  ) => void;
  const released = new Promise<Parameters<typeof release>[0]>((resolve) => {
    release = resolve;
  });
  let locked!: () => void;
  const ready = new Promise<void>((resolve) => {
    locked = resolve;
  });
  const done = db.transaction(async (tx) => {
    await lockProject({ tx, projectId, userId: ownerId });
    locked();
    const work = await released;
    await work?.(tx);
  });
  return { ready, release, done };
}

// NAT-571: lockProject reads every grant in one statement. It must still take
// the project lock before any grant lock, or a revocation that holds the
// project lock and deletes a grant would deadlock with it; and a grant revoked
// while it waited must not count.
export async function checkProjectLocks(db: Db, connectionString: string) {
  const ownerId = crypto.randomUUID();
  const editorId = crypto.randomUUID();
  const projectId = crypto.randomUUID();
  const other = createDb(connectionString);
  await db.insert(user).values(
    [ownerId, editorId].map((id) => ({
      id,
      name: id,
      email: `${id}@example.com`,
      createdAt: new Date(),
    })),
  );
  try {
    await db
      .insert(project)
      .values({ id: projectId, ownerId, name: projectId });
    await db
      .insert(projectCollaborator)
      .values({ projectId, userId: editorId, role: "editor" });

    // Revoked while waiting for the project lock.
    const revoker = holdProjectLock(db, projectId, ownerId);
    await revoker.ready;
    const reader = other.transaction((tx) =>
      lockProject({ tx, projectId, userId: editorId, access: "read" }),
    );
    assert.equal(await within(reader, 300), "waiting");
    revoker.release((tx) =>
      tx
        .delete(projectCollaborator)
        .where(
          and(
            eq(projectCollaborator.projectId, projectId),
            eq(projectCollaborator.userId, editorId),
          ),
        ),
    );
    await revoker.done;
    await assert.rejects(reader, /Project not found/);

    // Downgraded while waiting: the newest role decides.
    await db
      .insert(projectCollaborator)
      .values({ projectId, userId: editorId, role: "editor" });
    const downgrade = holdProjectLock(db, projectId, ownerId);
    await downgrade.ready;
    const writer = other.transaction((tx) =>
      lockProject({ tx, projectId, userId: editorId, access: "write" }),
    );
    assert.equal(await within(writer, 300), "waiting");
    downgrade.release((tx) =>
      tx
        .update(projectCollaborator)
        .set({ role: "viewer" })
        .where(eq(projectCollaborator.userId, editorId)),
    );
    await downgrade.done;
    await assert.rejects(writer, /Project not found/);

    // The workspace's metadata poll does not wait for a save's lock.
    const save = holdProjectLock(db, projectId, ownerId);
    await save.ready;
    const metadata = await within(
      getProjectMetadata({ db: other, projectId, userId: editorId }),
      2_000,
    );
    save.release();
    await save.done;
    assert(metadata !== "waiting", "metadata waited for the project lock");
    assert("value" in metadata, String((metadata as { error: unknown }).error));
    assert.equal(metadata.value.canWrite, false);
  } finally {
    await other.$client.end();
    await db.delete(project).where(eq(project.id, projectId));
    await db.delete(user).where(inArray(user.id, [ownerId, editorId]));
  }
}

// NAT-571: organization members are listed once per page. Every project of an
// organization shares one `people` array, which the response serializer
// writes once and then refers to.
export async function checkProjectListPeople(db: Db) {
  const adminId = crypto.randomUUID();
  const memberIds = [crypto.randomUUID(), crypto.randomUUID()];
  const organizationId = crypto.randomUUID();
  const projectIds: string[] = [crypto.randomUUID(), crypto.randomUUID()];
  await db.insert(user).values(
    [adminId, ...memberIds].map((id) => ({
      id,
      name: id,
      email: `${id}@example.com`,
      createdAt: new Date(),
    })),
  );
  await db.insert(organization).values({
    id: organizationId,
    name: "Listing",
    slug: organizationId,
    createdAt: new Date(),
  });
  try {
    await db.insert(member).values(
      [[adminId, "member,admin"], ...memberIds.map((id) => [id, "member"])].map(
        ([userId, role]) => ({
          id: crypto.randomUUID(),
          organizationId,
          userId: userId!,
          role: role!,
          createdAt: new Date(),
        }),
      ),
    );
    await db.insert(project).values(
      projectIds.map((id) => ({
        id,
        organizationId,
        organizationRole: null,
        name: id,
      })),
    );
    const listed = (await getProjects({ db, userId: adminId })).projects.filter(
      (item) => projectIds.includes(item.id),
    );
    assert.equal(listed.length, 2);
    const [first, second] = listed;
    assert(first && second);
    assert.equal(first.people, second.people);
    assert.deepEqual(
      first.people.map((person) => person.id).sort(),
      [adminId, ...memberIds].sort(),
    );
    // "member,admin" manages the organization's projects.
    assert(listed.every((item) => item.canManage && item.canWrite));
    // Both projects are closed to members, so a plain member lists neither.
    const plain = (
      await getProjects({ db, userId: memberIds[0]! })
    ).projects.filter((item) => projectIds.includes(item.id));
    assert.equal(plain.length, 0);
  } finally {
    await db.delete(organization).where(eq(organization.id, organizationId));
    await db.delete(user).where(inArray(user.id, [adminId, ...memberIds]));
  }
}
