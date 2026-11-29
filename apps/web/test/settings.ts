import assert from "node:assert/strict";

import { createDb } from "@texfolia/db";
import {
  aiMessage,
  aiRequest,
  aiRun,
  aiSettings,
  aiThread,
  member,
  organization,
  project,
  projectCollaborator,
  projectJob,
  projectNode,
  user,
} from "@texfolia/db/schema";
import { eq, inArray } from "drizzle-orm";
import * as v from "valibot";

import { updateProjectFormattingSchema } from "#/lib/projects";

import {
  getUsageDashboard,
  saveOrganizationAiCap,
} from "../src/lib/billing/server";
import { formatUsageCsv } from "../src/lib/billing/usage-analytics";
import {
  createProject,
  getProject,
  updateProjectFormatting,
} from "../src/lib/projects/server";
import {
  accountArchive,
  exportAccountData,
} from "../src/lib/settings/account-export.server";
import {
  getAccountUsage,
  saveAccountAiSettings,
} from "../src/lib/settings/account-settings.server";

const connection = process.env.INTEGRATION_DATABASE_URL;
assert(
  connection && new URL(connection).pathname.includes("test"),
  "Use an isolated Postgres test database",
);
const db = createDb(connection);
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
  assert.equal(original.formatIndent, 2);
  assert.equal(original.formatWrap, true);
  assert.equal(original.formatWidth, 80);
  const first = { indent: 4, wrap: false, width: 120 };
  await updateProjectFormatting({
    db,
    ownerId: owner,
    data: { projectId: personalId, formatting: first },
  });
  const shared = await getProject({
    db,
    ownerId: viewer,
    projectId: personalId,
  });
  assert.deepEqual(
    [shared.formatIndent, shared.formatWrap, shared.formatWidth],
    [4, false, 120],
  );
  const second = { indent: 3, wrap: true, width: 90 };
  await updateProjectFormatting({
    db,
    ownerId: editor,
    data: { projectId: personalId, formatting: second },
  });
  for (const ownerId of [viewer, outsider])
    await assert.rejects(
      updateProjectFormatting({
        db,
        ownerId,
        data: { projectId: personalId, formatting: first },
      }),
      /Project not found/,
    );
  const unchanged = await getProject({
    db,
    ownerId: owner,
    projectId: personalId,
  });
  assert.equal(unchanged.formatIndent, 3);
  assert.equal(unchanged.formatWidth, 90);
  assert.equal(
    v.safeParse(updateProjectFormattingSchema, {
      projectId: personalId,
      formatting: { ...first, width: 5 },
    }).success,
    false,
  );
  await db
    .insert(project)
    .values({ id: orgProjectId, organizationId: orgId, name: "Team settings" });
  await updateProjectFormatting({
    db,
    ownerId: editor,
    data: { projectId: orgProjectId, formatting: first },
  });
  assert.equal(
    (await getProject({ db, ownerId: editor, projectId: orgProjectId }))
      .formatIndent,
    4,
  );
  await assert.rejects(
    updateProjectFormatting({
      db,
      ownerId: owner,
      data: { projectId: orgProjectId, formatting: first },
    }),
    /Project not found/,
  );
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
  await db
    .update(aiSettings)
    .set({ defaultModel: "existing-model" })
    .where(eq(aiSettings.userId, owner));
  await saveAccountAiSettings(db, owner, { kind: "cap", dollars: 0 });
  assert.equal(
    (await db.select().from(aiSettings).where(eq(aiSettings.userId, owner)))[0]
      ?.defaultModel,
    "existing-model",
  );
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
  await db.insert(aiMessage).values(
    chats.map(({ id: threadId }) => ({
      threadId,
      id: "reply",
      position: 0,
      message: {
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
    })),
  );
  const runId = crypto.randomUUID();
  await db.insert(aiRun).values({
    id: runId,
    userId: owner,
    clientRunId: runId,
    projectId: personalId,
    model: "model",
    stripeCustomerId: "cus",
    stripeSubscriptionId: "sub",
    accountId: "account",
    gatewayId: "gateway",
    meterEventName: "meter",
  });
  await db.insert(aiRequest).values(
    [250_000_000, 500_000_000].map((chargedNanos) => ({
      runId,
      model: "model",
      reservedNanos: 0,
      chargedNanos,
    })),
  );
  let closed = 0;
  async function exported(userId: string) {
    const archive = accountArchive({
      openDb() {
        const own = createDb(connection!);
        const end = own.$client.end.bind(own.$client);
        own.$client.end = (async () => {
          closed++;
          await end();
        }) as typeof own.$client.end;
        return own;
      },
      bucket: {
        get: (async (key: string) =>
          key === "fixture/source"
            ? new Response("source text")
            : null) as never,
      },
      userId,
      data: await exportAccountData(db, userId),
    });
    return new TextDecoder().decode(await new Response(archive).arrayBuffer());
  }
  // Archives are uncompressed.
  const owned = await exported(owner);
  for (const text of [
    "account.json",
    '"chargedDollars": 0.75',
    `ai-chats/${chats[0]!.id}.json`,
    "quoted-source",
    "projects/Settings access/sized.tex",
    "source text",
    "missing-files.txt",
    "projects/Settings access/lost.tex",
  ])
    assert(owned.includes(text), text);
  assert(!owned.includes("deleted.tex"));
  assert(!owned.includes(chats[1]!.id));
  const others = await exported(editor);
  assert(others.includes(`ai-chats/${chats[1]!.id}.json`));
  assert(others.includes(`ai-chats/${chats[2]!.id}.json`));
  assert(others.includes("said"));
  for (const text of ["quoted-source", "projects/", "source text", runId])
    assert(!others.includes(text), text);
  assert.equal(closed, 2);
  // Usage & cost dashboard: personal aggregation, reserved vs charged, org auth, and CSV.
  await db.insert(aiRequest).values({
    runId,
    model: "model",
    status: "pending",
    reservedNanos: 250_000_000,
    chargedNanos: null,
  });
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
  const personalCsv = formatUsageCsv(personalDash);
  assert(personalCsv.includes("record_type,date,payer"));
  assert(
    personalCsv.includes("ai_by_model,,Personal,,,model,0.750000,0.250000"),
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
  await db.delete(aiRequest).where(eq(aiRequest.runId, runId));
  await db.delete(aiRun).where(eq(aiRun.id, runId));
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
