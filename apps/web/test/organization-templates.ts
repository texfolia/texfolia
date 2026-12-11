import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { and, eq } from "drizzle-orm";
import { Miniflare } from "miniflare";
import { chromium } from "playwright";

import {
  member,
  organization,
  organizationTemplate,
  project,
  projectNode,
  session,
  user,
} from "#/lib/db/schema";
import { prepareSourceBytes } from "#/lib/storage/server";
import {
  changeTemplateVisibility,
  collectDiscardedTemplates,
} from "#/lib/templates/hosted.server";

import { withBuildsFixture } from "./builds/miniflare";
import {
  builtServerWorkerOptions,
  reserveLocalPort,
  signSessionCookieValue,
} from "./harness";
import { testDatabase } from "./test-database";

const { db, connectionString } = await testDatabase();
const directory = await mkdtemp(join(tmpdir(), "texfolia-org-templates-"));
const { port, origin } = await reserveLocalPort();
const secret = "organization-template-fixture-secret";
const mf = new Miniflare({
  ...withBuildsFixture(
    await builtServerWorkerOptions({
      name: "org-templates-test",
      connectionString,
      bindings: { BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: origin },
    }),
    async () => Response.json(null),
  ),
  port,
  resourcePersistencePath: directory,
});
const browser = await chromium.launch();

const orgId = crypto.randomUUID();
const projectId = crypto.randomUUID();
const rootId = crypto.randomUUID();
const orgSlug = `test-acme-${orgId.slice(0, 8)}`;
const address = `/templates/${orgSlug}/research-notes`;
const settings = `/settings/organizations?organizationId=${orgId}`;
const encoder = new TextEncoder();

async function account(name: string) {
  const id = crypto.randomUUID();
  const token = crypto.randomUUID();
  const now = new Date();
  await db.insert(user).values({
    id,
    name,
    email: `${id}@example.com`,
    emailVerified: true,
    createdAt: now,
    updatedAt: now,
  });
  await db.insert(session).values({
    id: crypto.randomUUID(),
    userId: id,
    token,
    createdAt: now,
    updatedAt: now,
    expiresAt: new Date(Date.now() + 3600_000),
  });
  const context = await browser.newContext();
  await context.addCookies([
    {
      name: "better-auth.session_token",
      value: signSessionCookieValue(secret, token),
      url: origin,
    },
  ]);
  return { id, page: await context.newPage() };
}

try {
  const bucket = await mf.getR2Bucket("SOURCES");
  const admin = await account("Template admin");
  const teammate = await account("Organization member");
  const reader = await account("Template reader");
  await db.insert(organization).values({
    id: orgId,
    slug: orgSlug,
    name: "Acme Lab",
    createdAt: new Date(),
  });
  await db.insert(member).values([
    {
      id: crypto.randomUUID(),
      userId: admin.id,
      organizationId: orgId,
      role: "admin,member",
      createdAt: new Date(),
    },
    {
      id: crypto.randomUUID(),
      userId: teammate.id,
      organizationId: orgId,
      role: "member",
      createdAt: new Date(),
    },
  ]);
  await db
    .insert(project)
    .values({ id: projectId, organizationId: orgId, name: "Lab notes" });
  const original = "Saved draft snapshot";
  const text = await prepareSourceBytes(projectId, encoder.encode(original));
  const bytes = Uint8Array.of(0, 128, 255);
  const binary = await prepareSourceBytes(projectId, bytes);
  await bucket.put(text.objectKey, text.bytes);
  await bucket.put(binary.objectKey, binary.bytes);
  await db.insert(projectNode).values([
    { id: rootId, projectId, name: "Lab notes", kind: "folder", sizeBytes: 0n },
    {
      projectId,
      parentId: rootId,
      name: "main.tex",
      kind: "text",
      objectKey: text.objectKey,
      sizeBytes: text.sizeBytes,
    },
    {
      projectId,
      parentId: rootId,
      name: "figure.bin",
      kind: "binary",
      objectKey: binary.objectKey,
      sizeBytes: binary.sizeBytes,
    },
  ]);

  await admin.page.goto(origin + settings);
  await admin.page.getByRole("button", { name: "New template" }).click();
  await admin.page.getByLabel("Title", { exact: true }).fill("Research Notes");
  await admin.page
    .getByLabel("Description", { exact: true })
    .fill("A lab notebook.");
  await admin.page
    .getByLabel("License", { exact: true })
    .selectOption("CC-BY-4.0");
  await admin.page.getByRole("button", { name: "Save draft" }).click();
  await admin.page.getByText("Private draft", { exact: true }).waitFor();
  assert.equal((await fetch(origin + address)).status, 404);

  const [draft] = await db
    .select()
    .from(organizationTemplate)
    .where(eq(organizationTemplate.organizationId, orgId));
  assert(draft);
  await teammate.page.goto(origin + settings);
  await teammate.page.getByRole("heading", { name: "Organizations" }).waitFor();
  assert.equal(
    await teammate.page.getByRole("button", { name: "New template" }).count(),
    0,
  );
  await assert.rejects(
    changeTemplateVisibility(db, teammate.id, {
      action: "publish",
      templateId: draft.id,
      organizationId: orgId,
      confirmedRights: true,
    }),
    /Only organization owners and admins/,
  );
  assert.equal((await fetch(origin + address)).status, 404);

  const updated = await prepareSourceBytes(
    projectId,
    encoder.encode("The source project changed."),
  );
  await bucket.put(updated.objectKey, updated.bytes);
  await db
    .update(projectNode)
    .set({ objectKey: updated.objectKey, sizeBytes: updated.sizeBytes })
    .where(eq(projectNode.objectKey, text.objectKey));
  await bucket.delete(text.objectKey);

  await admin.page
    .getByRole("checkbox", { name: /I reviewed the saved files/ })
    .check();
  await admin.page
    .getByRole("button", { name: "Publish", exact: true })
    .click();
  const openLink = admin.page.getByRole("link", { name: "Open template" });
  await openLink.waitFor();
  assert.equal(await openLink.getAttribute("href"), address);

  const publicPage = await browser.newPage();
  assert.equal((await publicPage.goto(origin + address))?.status(), 200);
  await publicPage.getByRole("heading", { name: "Research Notes" }).waitFor();
  await publicPage.getByText("figure.bin", { exact: true }).waitFor();
  const signIn = publicPage.getByRole("link", {
    name: "Sign in to use this template",
  });
  assert.equal(
    new URL((await signIn.getAttribute("href"))!, origin).searchParams.get(
      "redirectTo",
    ),
    address,
  );
  await publicPage.close();

  await reader.page.goto(origin + address);
  await reader.page.getByLabel("Project name").fill("My research notes");
  const [useRequest] = await Promise.all([
    reader.page.waitForRequest(
      (request) =>
        request.method() === "POST" &&
        request.headers()["content-type"]?.includes("application/json") ===
          true &&
        Boolean(request.postData()?.includes("My research notes")),
    ),
    reader.page.getByRole("button", { name: "Use this template" }).click(),
  ]);
  await reader.page.waitForURL(/\/project\/[\da-f-]+$/);
  const [created] = await db
    .select()
    .from(project)
    .where(
      and(
        eq(project.ownerId, reader.id),
        eq(project.name, "My research notes"),
      ),
    );
  assert(created);
  const copies = await db
    .select()
    .from(projectNode)
    .where(eq(projectNode.projectId, created.id));
  const copiedText = copies.find(({ name }) => name === "main.tex");
  const copiedBinary = copies.find(({ name }) => name === "figure.bin");
  assert(copiedText?.objectKey && copiedBinary?.objectKey);
  assert.notEqual(copiedBinary.objectKey, binary.objectKey);
  assert.equal(
    await (await bucket.get(copiedText.objectKey))?.text(),
    original,
  );
  assert.deepEqual(
    new Uint8Array(
      (await (await bucket.get(copiedBinary.objectKey))?.arrayBuffer()) ?? [],
    ),
    bytes,
  );

  await admin.page
    .getByRole("button", { name: "Unpublish", exact: true })
    .click();
  await admin.page.getByText("Private draft", { exact: true }).waitFor();
  assert.equal((await fetch(origin + address)).status, 404);
  const blockedName = "Should not be created";
  const requestBody = useRequest.postData();
  assert(requestBody);
  const rejection = await reader.page.request.post(useRequest.url(), {
    headers: { ...useRequest.headers(), Origin: origin },
    data: requestBody.replace("My research notes", blockedName),
  });
  assert.match(await rejection.text(), /This template is unavailable/);
  const blocked = await db
    .select({ id: project.id })
    .from(project)
    .where(and(eq(project.ownerId, reader.id), eq(project.name, blockedName)));
  assert.deepEqual(
    blocked,
    [],
    "the create endpoint rejects unpublished templates",
  );

  await admin.page.getByRole("button", { name: "Discard draft" }).click();
  await admin.page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Discard draft" })
    .click();
  await admin.page.getByText("Draft discarded.").waitFor();
  const interrupted = crypto.randomUUID();
  await db.insert(organizationTemplate).values({
    ...draft,
    id: interrupted,
    slug: "interrupted",
    state: "preparing",
    createdAt: new Date(Date.now() - 2 * 60 * 60_000),
  });
  await bucket.put(`templates/${interrupted}/sources.json`, "[]");
  assert.equal(
    (await fetch(`${origin}/templates/${orgSlug}/interrupted`)).status,
    404,
  );
  await collectDiscardedTemplates(db, bucket);
  assert.equal(
    (
      await db
        .select()
        .from(organizationTemplate)
        .where(eq(organizationTemplate.id, interrupted))
    ).length,
    0,
  );
  assert.equal((await bucket.list({ prefix: "templates/" })).objects.length, 0);
  assert.equal(
    await (await bucket.get(copiedText.objectKey))?.text(),
    original,
  );
  console.log(
    "Organization templates passed in Chromium: private draft, role checks, publishing, public URL, independent project copy, unpublish, and discard.",
  );
} finally {
  await browser.close();
  await mf.dispose();
  await db.$client.end();
  await rm(directory, { recursive: true, force: true });
}
