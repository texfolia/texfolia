import assert from "node:assert/strict";

import { eq, inArray } from "drizzle-orm";

import {
  aiThread,
  aiTurn,
  creditEntry,
  member,
  organization,
  project,
  projectCollaborator,
  projectJob,
  projectNode,
  user,
} from "~/db/schema";

import {
  getAiSettings,
  saveAiPreferences,
} from "../src/features/billing/metering";
import { saveOrganizationAiCap } from "../src/features/billing/overview";
import { formatUsageCsv } from "../src/features/billing/usage-analytics";
import { getUsageDashboard } from "../src/features/billing/usage-analytics.server";
import {
  createProject,
  getProject,
} from "../src/features/projects/projects.server";
import {
  getAccountUsage,
  saveAccountAiSettings,
} from "../src/features/settings/account-settings.server";
import { testDatabase } from "./test-database";

const { db } = await testDatabase();
const ids = Array.from({ length: 4 }, () => crypto.randomUUID());
const [owner, editor, viewer, outsider] = ids;
assert(owner && editor && viewer && outsider);
const orgId = crypto.randomUUID();
const personalId = crypto.randomUUID();
const orgProjectId = crypto.randomUUID();
try {
  await db.insert(user).values(
    ids.map((id) => ({
      id,
      name: "Settings test",
      email: `${id}@example.com`,
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    })),
  );
  await db.insert(organization).values({
    id: orgId,
    name: "Settings team",
    slug: orgId,
    createdAt: new Date(),
  });
  await db.insert(member).values({
    id: crypto.randomUUID(),
    userId: editor,
    organizationId: orgId,
    role: "member",
    createdAt: new Date(),
  });
  await createProject({
    db,
    ownerId: owner,
    data: { id: personalId, name: "Settings access" },
  });
  await db.insert(projectCollaborator).values([
    { projectId: personalId, userId: editor, role: "editor" },
    { projectId: personalId, userId: viewer, role: "viewer" },
  ]);
  const original = await getProject({
    db,
    ownerId: viewer,
    projectId: personalId,
  });
  assert.equal(original.canWrite, false);
  await db
    .insert(project)
    .values({ id: orgProjectId, organizationId: orgId, name: "Team settings" });
  const root = await db.query.projectNode.findFirst({
    where: { projectId: personalId, parentId: { isNull: true } },
  });
  assert(root);
  await db.insert(projectNode).values({
    projectId: personalId,
    parentId: root.id,
    name: "sized.tex",
    kind: "text",
    objectKey: "fixture/source",
    sizeBytes: 123n,
  });
  await db.insert(projectJob).values([
    {
      projectId: personalId,
      status: "succeeded",
      sizeBytes: 0n,
      durationMs: 30_000,
    },
    {
      projectId: personalId,
      status: "failed",
      sizeBytes: 0n,
      durationMs: 15_000,
    },
  ]);
  await saveAccountAiSettings(db, owner, { kind: "cap", dollars: 12.34 });
  const usage = await getAccountUsage(db, owner);
  assert.equal(usage.sourceBytes, "123");
  assert.equal(usage.compiles.total, 2);
  assert.equal(usage.compiles.succeeded, 1);
  assert.equal(usage.compiles.failed, 1);
  assert.equal(usage.monthlyCapDollars, 12.34);
  await saveAiPreferences(db, owner, { defaultModel: "existing-model" });
  await saveAccountAiSettings(db, owner, { kind: "cap", dollars: 0 });
  assert.equal((await getAiSettings(db, owner)).defaultModel, "existing-model");
  // The export: the owner's files, all their chats, and nothing of others'.
  await db.insert(projectNode).values([
    {
      projectId: personalId,
      parentId: root.id,
      name: "lost.tex",
      kind: "text",
      objectKey: "fixture/lost",
      sizeBytes: 1n,
    },
    {
      projectId: personalId,
      parentId: root.id,
      name: "deleted.tex",
      kind: "text",
      objectKey: "fixture/deleted",
      sizeBytes: 1n,
      deletedAt: new Date(),
    },
  ]);
  const chats = await db
    .insert(aiThread)
    .values([
      { userId: owner, projectId: personalId, title: "Owned" },
      { userId: editor, projectId: personalId, title: "Shared" },
      { userId: editor, projectId: orgProjectId, title: "Team" },
    ])
    .returning({ id: aiThread.id });
  await db.insert(aiTurn).values(
    chats.map(({ id: threadId }) => ({
      threadId,
      position: 0,
      clientRunId: "fixture",
      model: "model",
      status: "succeeded" as const,
      prompt: {
        id: "prompt",
        role: "user",
        parts: [{ type: "text", content: "asked" }],
      },
      reply: [
        {
          id: "reply",
          role: "assistant",
          parts: [
            { type: "text", content: "said" },
            { type: "thinking", content: "quoted-source" },
            {
              type: "tool-result",
              toolCallId: "call",
              content: "quoted-source",
              state: "complete",
            },
          ],
        },
      ],
    })),
  );
  // Two priced requests and one still pending, billed to the owner.
  const runId = crypto.randomUUID();
  const now = new Date();
  await db.insert(creditEntry).values(
    [
      { state: "settled" as const, nanos: 250_000_000n },
      { state: "settled" as const, nanos: 500_000_000n },
      { state: "pending" as const, nanos: 250_000_000n },
    ].map(({ state, nanos }) => ({
      id: `ai:${crypto.randomUUID()}`,
      accountId: owner,
      kind: "usage" as const,
      state,
      amountNanos: -nanos,
      meter: "ai" as const,
      units: 0n,
      includedUnits: 0n,
      quotedNanos: nanos,
      periodStart: now,
      userId: owner,
      projectId: personalId,
      turnId: runId,
      details: { model: "model" },
    })),
  );
  const personalDash = await getUsageDashboard(db, {
    userId: owner,
    period: "current_month",
    stripe: null,
  });
  assert.equal(personalDash.scope, "personal");
  assert.equal(personalDash.ai.spentDollars, 0.75);
  assert.equal(personalDash.ai.reservedDollars, 0.25);
  assert.equal(personalDash.ai.byModel[0]?.model, "model");
  assert.equal(personalDash.ai.byProject[0]?.projectId, personalId);
  assert.equal(personalDash.compiles.total, 2);
  assert.equal(personalDash.compiles.totalMinutes, 0.75);
  assert.equal(personalDash.ai.byMember.length, 0);
  assert.equal(personalDash.ai.pendingRequests, 1);
  assert.equal(personalDash.ai.totalInputTokens, 0);
  assert.equal(
    personalDash.ai.daily.reduce((sum, day) => sum + day.requests, 0),
    3,
  );
  assert.equal(personalDash.ai.byProject[0]?.requests, 3);
  assert.equal(personalDash.compiles.byProject[0]?.total, 2);
  assert.equal(
    personalDash.compiles.daily.reduce((sum, day) => sum + day.total, 0),
    2,
  );
  const personalCsv = formatUsageCsv(personalDash);
  assert(personalCsv.includes("record_type,date,payer"));
  assert(
    personalCsv.includes("ai_by_model,,Personal,,,model,,0.750000,0.250000"),
  );
  // Regular org member cannot read org usage dashboard (403); outsider gets 404.
  await assert.rejects(
    getUsageDashboard(db, {
      userId: editor,
      organizationId: orgId,
      stripe: null,
    }),
    /owner or admin/,
  );
  await assert.rejects(
    getUsageDashboard(db, {
      userId: outsider,
      organizationId: orgId,
      stripe: null,
    }),
    /Organization not found/,
  );
  // Promote viewer to org admin and verify org usage dashboard + cap + tenant isolation.
  await db.insert(member).values({
    id: crypto.randomUUID(),
    userId: viewer,
    organizationId: orgId,
    role: "admin",
    createdAt: new Date(),
  });
  await saveOrganizationAiCap(db, {
    userId: viewer,
    organizationId: orgId,
    dollars: 50,
  });
  const orgDash = await getUsageDashboard(db, {
    userId: viewer,
    organizationId: orgId,
    stripe: null,
  });
  assert.equal(orgDash.scope, "organization");
  assert.equal(orgDash.ai.monthlyCapDollars, 50);
  assert.equal(orgDash.ai.spentDollars, 0);
  assert.equal(orgDash.seats?.memberCount, 2);
  assert.equal(orgDash.ai.byMember.length, 0);
  // Usage billed to the organization counts for it, per member.
  await db
    .update(creditEntry)
    .set({ accountId: orgId })
    .where(eq(creditEntry.turnId, runId));
  const billedDash = await getUsageDashboard(db, {
    userId: viewer,
    organizationId: orgId,
    stripe: null,
  });
  assert.equal(billedDash.ai.spentDollars, 0.75);
  assert.deepEqual(
    billedDash.ai.byMember.map(({ userId, name, requests }) => ({
      userId,
      name,
      requests,
    })),
    [{ userId: owner, name: "Settings test", requests: 3 }],
  );
  assert.equal(billedDash.ai.byProject[0]?.projectName, "Settings access");
  assert.equal(billedDash.ai.byModel[0]?.chargedDollars, 0.75);
  await db.delete(creditEntry).where(eq(creditEntry.turnId, runId));
  console.info(
    "Settings integration passed: account export, project defaults, owner/editor/viewer/outsider and organization access, shared reads, validation, source/compile totals, and independent AI cap updates",
  );
} finally {
  await db
    .delete(project)
    .where(inArray(project.id, [personalId, orgProjectId]));
  await db.delete(organization).where(eq(organization.id, orgId));
  await db.delete(user).where(inArray(user.id, ids));
  await db.$client.end();
}
