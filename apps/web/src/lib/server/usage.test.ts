import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { inArray } from "drizzle-orm";

import { createDb, type Db } from "./db/index.ts";
import {
  aiRun,
  aiThread,
  creditEntry,
  member,
  organization,
  project,
  user,
} from "./db/schema.ts";
import { DATABASE_URL, runDbTests } from "./db/testing.ts";
import {
  listUsageEntries,
  listUsageMonths,
  loadMonthlyUsage,
} from "./usage.ts";

describe.skipIf(!runDbTests)("usage", () => {
  let db: Db;
  const organizationId = `usage-test-${crypto.randomUUID()}`;
  const ownerId = `usage-owner-${crypto.randomUUID()}`;
  const memberId = `usage-member-${crypto.randomUUID()}`;
  const month = new Date("2026-02-01T00:00:00Z");
  const scope = (viewerId: string) => ({
    organizationId,
    viewerId,
    canManage: viewerId === ownerId,
    month,
  });

  beforeAll(async () => {
    db = await createDb(DATABASE_URL);
    const now = new Date();
    await db.insert(user).values(
      [ownerId, memberId].map((id) => ({
        id,
        name: id === ownerId ? "Owner" : "Member",
        email: `${id}@example.com`,
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      })),
    );
    await db.insert(organization).values({
      id: organizationId,
      name: "Usage test",
      slug: organizationId,
      createdAt: now,
    });
    await db.insert(member).values(
      [ownerId, memberId].map((userId) => ({
        id: crypto.randomUUID(),
        organizationId,
        userId,
        role: userId === ownerId ? "owner" : "member",
        createdAt: now,
      })),
    );
    const [open, closed] = await db
      .insert(project)
      .values([
        { organizationId, name: "Open" },
        { organizationId, name: "Closed", memberRole: null },
      ])
      .returning();
    const replies = [
      { userId: memberId, project: open!, title: "Mine", day: "03" },
      { userId: ownerId, project: open!, title: "Theirs", day: "03" },
      { userId: ownerId, project: closed!, title: "Secret", day: "28" },
    ];
    for (const { userId, project, title, day } of replies) {
      const [thread] = await db
        .insert(aiThread)
        .values({ userId, projectId: project.id, title })
        .returning();
      const runId = crypto.randomUUID();
      await db.insert(aiRun).values({
        id: runId,
        threadId: thread!.id,
        userId,
        model: "@cf/test/scripted",
        status: "completed",
      });
      await db.insert(creditEntry).values({
        id: `ai:${runId}`,
        accountId: organizationId,
        kind: "usage",
        state: "settled",
        amountNanos: title === "Secret" ? -5n : 0n,
        meter: "ai",
        units: 100n,
        includedUnits: 0n,
        quotedNanos: 10n,
        periodStart: month,
        userId,
        projectId: project.id,
        runId,
        createdAt: new Date(`2026-02-${day}T23:30:00Z`),
      });
    }
  });

  afterAll(async () => {
    await db
      .delete(organization)
      .where(inArray(organization.id, [organizationId]));
    await db.delete(user).where(inArray(user.id, [ownerId, memberId]));
  });

  test("adds up a month by day, project, model and person", async () => {
    const { ai, compile } = await loadMonthlyUsage(db, scope(ownerId));
    expect(ai).toMatchObject({ count: 3, amount: 30, prepaidNanos: 5 });
    expect(ai.days).toHaveLength(28);
    expect([ai.days[2], ai.days[27]]).toEqual([20, 10]);
    const named = (shares: { name: string; amount: number }[]) =>
      shares.map(({ name, amount }) => [name, amount]);
    expect(named(ai.projects)).toEqual([
      ["Open", 20],
      ["Closed", 10],
    ]);
    expect(named(ai.models)).toEqual([["scripted", 30]]);
    expect(named(ai.people)).toEqual([
      ["Owner", 20],
      ["Member", 10],
    ]);
    expect(compile.count).toBe(0);
    expect(await listUsageMonths(db, organizationId)).toContainEqual(month);
  });

  test("hides what the viewer cannot open", async () => {
    const { ai } = await loadMonthlyUsage(db, scope(memberId));
    expect(ai.projects.map(({ name }) => name)).toEqual([
      "Open",
      "Private project",
    ]);
    expect(ai.people).toEqual([]);

    const seen = async (viewerId: string) =>
      (await listUsageEntries(db, scope(viewerId), { limit: 10 }))
        .map(({ chat, project, person }) =>
          [chat, project.name, person].join(", "),
        )
        .sort();
    expect(await seen(memberId)).toEqual([
      "Mine, Open, ",
      "Private chat, Open, ",
      "Private chat, Private project, ",
    ]);
    expect(await seen(ownerId)).toEqual([
      "Private chat, Open, Member",
      "Secret, Closed, Owner",
      "Theirs, Open, Owner",
    ]);
  });
});
