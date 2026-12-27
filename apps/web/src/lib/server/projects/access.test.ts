import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { eq } from "drizzle-orm";

import { createDb, type Db } from "../db/index";
import {
  member,
  organization,
  project,
  projectCollaborator,
  projectJob,
  projectShareLink,
  projectTag,
  projectTeam,
  tag,
  team,
  teamMember,
  user,
} from "../db/schema";
import { DATABASE_URL, runDbTests } from "../db/testing";
import {
  canComment,
  canManage,
  canWrite,
  listRecentProjects,
  listUserProjects,
  resolveProjectAccess,
  sha256Hex,
} from "./access";

describe("project access", () => {
  test("enforces role capabilities", () => {
    expect(canWrite("owner")).toBe(true);
    expect(canWrite("editor")).toBe(true);
    expect(canWrite("reviewer")).toBe(false);
    expect(canWrite("viewer")).toBe(false);
    expect(canComment("reviewer")).toBe(true);
    expect(canComment("viewer")).toBe(false);
    expect(canManage("owner")).toBe(true);
    expect(canManage("editor")).toBe(false);
  });

  test("computes deterministic SHA-256 hex digests", async () => {
    const h1 = await sha256Hex("hello texfolia");
    const h2 = await sha256Hex("hello texfolia");
    expect(h1).toHaveLength(64);
    expect(h1).toBe(h2);
  });
});

describe.skipIf(!runDbTests)("who can open a project", () => {
  let db: Db;
  const userId = `access-${crypto.randomUUID()}`;
  const own = `access-own-${crypto.randomUUID()}`;
  const joined = `access-joined-${crypto.randomUUID()}`;
  const foreign = `access-foreign-${crypto.randomUUID()}`;
  const teamId = crypto.randomUUID();
  const now = new Date();

  beforeAll(async () => {
    db = await createDb(DATABASE_URL);
    await db.insert(user).values({
      id: userId,
      name: "Reader",
      email: `${userId}@example.com`,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(organization).values(
      [own, joined, foreign].map((id) => ({
        id,
        name: id,
        slug: id,
        createdAt: now,
      })),
    );
    await db.insert(member).values(
      [
        { organizationId: own, role: "admin" },
        { organizationId: joined, role: "member" },
      ].map((row) => ({
        ...row,
        id: crypto.randomUUID(),
        userId,
        createdAt: now,
      })),
    );
    await db.insert(team).values({
      id: teamId,
      name: "Team",
      organizationId: joined,
      createdAt: now,
    });
    await db
      .insert(teamMember)
      .values({ id: crypto.randomUUID(), teamId, userId, createdAt: now });
  });

  afterAll(async () => {
    for (const id of [own, joined, foreign])
      await db.delete(organization).where(eq(organization.id, id));
    await db.delete(user).where(eq(user.id, userId));
    await db.$client.end();
  });

  const add = async (values: Omit<typeof project.$inferInsert, "name">) => {
    const [created] = await db
      .insert(project)
      .values({ name: crypto.randomUUID(), ...values })
      .returning();
    return created!.id;
  };
  const roleIn = async (projectId: string, shareToken?: string) =>
    (await resolveProjectAccess(db, projectId, userId, shareToken))?.role;

  test("the strongest role counts, and lists agree with it", async () => {
    const owned = await add({ organizationId: own, memberRole: null });
    const closed = await add({ organizationId: joined, memberRole: null });
    const viewed = await add({ organizationId: joined, memberRole: "viewer" });
    const teamed = await add({ organizationId: joined, memberRole: "viewer" });
    const shared = await add({ organizationId: foreign });
    const unknown = await add({ organizationId: foreign });
    await db
      .insert(projectTeam)
      .values({ projectId: teamed, teamId, role: "editor" });
    await db.insert(projectCollaborator).values([
      { projectId: teamed, userId, role: "reviewer" },
      { projectId: shared, userId, role: "reviewer" },
    ]);
    const roles = {
      [owned]: "owner",
      [viewed]: "viewer",
      [teamed]: "editor",
      [shared]: "reviewer",
    };
    for (const id of [owned, viewed, teamed, shared, closed, unknown])
      expect(await roleIn(id)).toBe(roles[id] as never);
    expect(
      Object.fromEntries(
        (await listUserProjects(db, userId)).map(({ id, role }) => [id, role]),
      ),
    ).toEqual(roles as never);
    expect(
      (await listRecentProjects(db, userId, 8)).map(({ id }) => id).sort(),
    ).toEqual(Object.keys(roles).sort());

    const token = crypto.randomUUID();
    await db.insert(projectShareLink).values({
      projectId: unknown,
      role: "viewer",
      tokenHash: await sha256Hex(token),
      createdBy: userId,
    });
    expect(await roleIn(unknown, token)).toBe("viewer");
    expect(await roleIn(closed, token)).toBeUndefined();
    await db
      .update(project)
      .set({ deletedAt: now })
      .where(eq(project.id, unknown));
    expect(await roleIn(unknown, token)).toBeUndefined();
  });

  test("a project is listed however many others were changed since", async () => {
    const old = await add({
      organizationId: joined,
      updatedAt: new Date("2020-01-01"),
    });
    await db.insert(project).values(
      Array.from({ length: 150 }, () => ({
        name: crypto.randomUUID(),
        organizationId: joined,
        memberRole: null,
      })),
    );
    const listed = await listUserProjects(db, userId);
    expect(listed.at(-1)?.id).toBe(old);
    expect(listed.length).toBeLessThan(150);
    expect(await listRecentProjects(db, userId, 2)).toHaveLength(2);
  });

  test("a listed project has its latest PDF and the person's own tags", async () => {
    const id = await add({ organizationId: own });
    const jobs = await db
      .insert(projectJob)
      .values(
        (["succeeded", "succeeded", "failed"] as const).map((status, i) => ({
          projectId: id,
          status,
          sizeBytes: 0n,
          createdAt: new Date(now.getTime() + i),
        })),
      )
      .returning();
    const tags = await db
      .insert(tag)
      .values([
        { userId, name: "thesis" },
        { userId, name: "draft" },
      ])
      .returning();
    await db
      .insert(projectTag)
      .values(tags.map(({ id: tagId }) => ({ projectId: id, tagId })));
    const find = async (view?: "trash") =>
      (await listUserProjects(db, userId, view)).find((item) => item.id === id);
    expect(await find()).toMatchObject({
      latestBuildId: jobs[1]!.id,
      tags: [{ name: "draft" }, { name: "thesis" }],
      canManage: true,
    });

    const deletedAt = new Date("2026-01-02");
    await db.update(project).set({ deletedAt }).where(eq(project.id, id));
    expect(await find()).toBeUndefined();
    expect(await find("trash")).toMatchObject({
      updatedAt: deletedAt.toISOString(),
    });
  });
});
