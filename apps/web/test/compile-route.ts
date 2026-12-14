import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { eq } from "drizzle-orm";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import * as v from "valibot";

import {
  prepaidAccount,
  prepaidUsage,
  projectCollaborator,
  projectJob,
  projectNode,
  session,
  subscription,
  user,
} from "#/db/schema";
import { plans } from "#/features/billing/plans";
import { msPerHour } from "#/features/billing/prepaid-pricing";
import { buildSnapshotSchema } from "#/features/builds/build-schema";
import { compileHeaders } from "#/features/builds/compiler-protocol";
import { readSourceTree } from "#/features/builds/source-tree";
import {
  compileHistoryLimit,
  compileHistorySchema,
  parseJobTimeline,
  sessionHistoryParam,
  timelineRetentionMs,
} from "#/features/compile/compile-history";
import { createCompileKey } from "#/features/compile/keys.server";
import { projectMetadataVersion } from "#/features/projects/metadata";
import {
  maxProjectFiles,
  projectFileLimitMessage,
} from "#/features/projects/path-policy";
import { hashSource } from "#/lib/storage";

import { lockProject, sharePrincipal } from "../src/features/projects/access";
import { getProjectMetadata } from "../src/features/projects/metadata.server";
import { createProject } from "../src/features/projects/projects.server";
import {
  createShareLink,
  getSharedProject,
  listShareLinks,
  revokeShareLink,
} from "../src/features/sharing/project-share-links.server";
import { shareCookieName } from "../src/features/sharing/share-token";
import {
  createCompilerFixture,
  serveCompiler,
} from "./builds/compiler-fixture";
import { buildsBindings } from "./builds/miniflare";
import {
  authFixtureBindings,
  bundleWorkerdModules,
  signSessionCookieHeader,
} from "./harness";
import { testDatabase } from "./test-database";

const { connectionString, db } = await testDatabase();
const directory = await mkdtemp(join(tmpdir(), "texfolia-compile-route-"));
const secret = "compile-route-integration-secret-not-for-production";
const cookies = new Map<string, string>();
const accepted = v.object({
  id: v.pipe(v.string(), v.uuid()),
  statusUrl: v.string(),
  revision: v.optional(v.number()),
});
const submissionSchema = v.object({
  id: v.string(),
  body: v.unknown(),
  status: v.number(),
});
const submissions: v.InferOutput<typeof submissionSchema>[] = [];
const buildInput = v.object({
  engine: v.string(),
  mainFile: v.string(),
  version: v.string(),
});
let engineCalls = 0;
// What the compiler read in the build's log.
const diagnostic = {
  severity: "warning",
  kind: "undefined-reference",
  source: "tex",
  message: "LaTeX Warning: Reference `a' on page 1 undefined on input line 3.",
  path: "main.tex",
  line: 3,
} as const;
const compiler = createCompilerFixture(
  () => {
    engineCalls++;
    return {
      pdf: "%PDF-compile-route-test",
      log: "compiled",
      diagnostics: [diagnostic],
      omittedDiagnostics: { "bad-box": 3 },
    };
  },
  async (key, bytes) => {
    await (await mf.getR2Bucket("BUILD_ARTIFACTS")).put(key, bytes);
  },
);
const served = serveCompiler(async (request) => {
  const body =
    request.method === "POST" ? await request.arrayBuffer() : undefined;
  if (body && new TextDecoder().decode(body).includes('"inlineSources"')) {
    return new Response("Fixture: LaTeX failed", {
      status: 422,
      headers: {
        "Content-Type": "text/plain",
        [compileHeaders.exitCode]: "1",
        [compileHeaders.timing]: JSON.stringify({
          engine: "pdflatex",
          temperature: "warm",
          inputPrepMs: 80,
          compileMs: 1,
          outputMs: 40,
        }),
      },
    });
  }
  return compiler.fetch(request.url, {
    method: request.method,
    headers: [...request.headers.entries()],
    body,
  });
});
let loseResponse = false;
// Output reads the coordinator served.
let coordinatorReads = 0;
let beforeSubmit = async () => {};
const modules = await bundleWorkerdModules(
  new URL("./compile-route/worker.ts", import.meta.url),
);
// The route, signed-session auth, Postgres, R2, queues, and build coordinator
// run for real. Only the compiler and a lost coordinator response are fixtures.
const workerdOptions = () => ({
  ...convertV4MiniflareOptions({
    modules,
    compatibilityDate: "2026-10-31",
    compatibilityFlags: ["nodejs_compat", "enable_nodejs_fs_module"],
    hyperdrives: { HYPERDRIVE: connectionString },
    ...buildsBindings,
    durableObjects: {
      ...buildsBindings.durableObjects,
      COLLABORATION: { className: "EventsRoom", useSQLite: true },
    },
    bindings: {
      BETTER_AUTH_SECRET: secret,
      BETTER_AUTH_URL: "http://localhost",
      STRIPE_SECRET_KEY: "sk_test_compile_fixture",
      ...authFixtureBindings,
      ...served.bindings,
    },
    serviceBindings: {
      // Observes submissions inside the coordinator's Durable Object.
      SUBMISSIONS: async (request) => {
        if (new URL(request.url).pathname === "/before") {
          await beforeSubmit();
          return new Response(null, { status: 204 });
        }
        if (new URL(request.url).pathname === "/read") {
          coordinatorReads++;
          return new Response(null, { status: 204 });
        }
        const submission = v.parse(submissionSchema, await request.json());
        submissions.push(submission);
        const lost = loseResponse && submission.status === 202;
        if (lost) loseResponse = false;
        return new Response(null, { status: lost ? 500 : 204 });
      },
    },
  }),
  resourcePersistencePath: directory,
});
let mf = new Miniflare(workerdOptions());

async function fixture() {
  const userId = crypto.randomUUID();
  cookies.set(userId, "");
  await db.insert(user).values({
    id: userId,
    name: "Compile test",
    email: `${userId}@example.com`,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  const token = crypto.randomUUID();
  await db.insert(session).values({
    id: crypto.randomUUID(),
    token,
    userId,
    expiresAt: new Date(Date.now() + 3600_000),
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  cookies.set(userId, signSessionCookieHeader(secret, token));
  const project = await createProject({
    db,
    ownerId: userId,
    data: { id: crypto.randomUUID(), name: "Compile retries" },
  });
  return { userId, projectId: project.id };
}

const compileRequest = { mainFile: "main.tex" };

async function submit(options: {
  userId: string;
  projectId: string;
  id: string;
  body?: unknown;
  headers?: Record<string, string>;
}) {
  return mf.dispatchFetch(
    `${(await mf.ready).origin}/api/compile/${options.projectId}`,
    {
      method: "POST",
      headers: {
        Cookie: cookies.get(options.userId) ?? "",
        "Content-Type": "application/json",
        "X-Compilation-Id": options.id,
        ...options.headers,
      },
      body: JSON.stringify(options.body ?? compileRequest),
    },
  );
}

async function completed(projectId: string, userId: string, id: string) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const response = await mf.dispatchFetch(
      `${(await mf.ready).origin}/api/compile/${projectId}?job=${id}`,
      { headers: { Cookie: cookies.get(userId) ?? "" } },
    );
    assert.equal(response.status, 200);
    const result = v.parse(
      v.object({ status: v.string() }),
      await response.json(),
    );
    if (result.status === "succeeded") return;
    assert.notEqual(result.status, "failed");
    await Bun.sleep(50);
  }
  assert.fail("Compilation never completed");
}

try {
  const original = { ...(await fixture()), id: crypto.randomUUID() };
  beforeSubmit = async () => {
    await Bun.sleep(16_000);
  };
  const first = await submit(original);
  beforeSubmit = async () => {};
  assert.equal(first.status, 202);
  assert.equal(
    v.parse(accepted, await first.clone().json()).revision,
    1,
    "A slow coordinator must still return compiler acceptance after 15 seconds",
  );
  const statusUrl = first.headers.get("Location");
  // Drop the submission response before the client can read its job details.
  await first.body?.cancel();
  const retry = await submit(original);
  assert.equal(retry.status, 202, await retry.clone().text());
  const repeated = v.parse(accepted, await retry.json());
  assert.equal(repeated.id, original.id);
  assert.equal(repeated.statusUrl, statusUrl);
  assert.equal(retry.headers.get("Location"), statusUrl);
  assert.equal(submissions.length, 1, "Retry must not submit to the compiler");
  await completed(original.projectId, original.userId, original.id);
  assert.equal(engineCalls, 1);
  const firstJob = compiler.requests.at(-1)?.job;
  assert.ok(firstJob, "The compiler is sent a job");
  const { sourceDateEpoch, ...sentJob } = firstJob;
  // TeX dates the PDF by when the build was asked for.
  assert.ok(
    Number.isInteger(sourceDateEpoch) &&
      Math.abs(Number(sourceDateEpoch) - Date.now() / 1000) < 300,
    `Unexpected sourceDateEpoch ${String(sourceDateEpoch)}`,
  );
  assert.deepEqual(
    sentJob,
    {
      projectId: original.projectId,
      engine: "pdflatex",
      mainFile: "main.tex",
      // The sources the route read, so the compiler need not query them.
      sources: [{ path: "main.tex", key: "", size: 0 }],
    },
    "New projects compile their saved sources with pdfLaTeX",
  );
  assert.equal(
    (await submit(original)).status,
    202,
    "Completed jobs remain retryable",
  );
  assert.equal(submissions.length, 1);

  const job = await db.query.projectJob.findFirst({
    where: { id: original.id },
  });
  assert.equal(job?.status, "succeeded", "GET reconciles the persisted job");
  const timeline = parseJobTimeline(job?.timing);
  assert(timeline.web?.receivedAt, "POST records the web receipt instant");
  assert(timeline.compiler?.acceptedAt, "GET persists the coordinator instant");
  assert(timeline.compiler?.publishedAt, "GET persists compiler timing");
  assert.equal(timeline.compiler?.delivery, "direct");
  const preview = {
    outcome: "rendered",
    submissionMs: 40,
    pollingMs: 300,
    downloadMs: 5,
    previewMs: 20,
    actionToPdfMs: 400,
    keystrokeToPdfMs: null,
    requestSentMs: 10,
    serverMs: 12,
    notifiedMs: 350,
  };
  const patched = await mf.dispatchFetch(
    `${(await mf.ready).origin}/api/compile/${original.projectId}?job=${original.id}`,
    {
      method: "PATCH",
      headers: {
        Cookie: cookies.get(original.userId) ?? "",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(preview),
    },
  );
  assert.equal(patched.status, 204);
  const reported = await db.query.projectJob.findFirst({
    where: { id: original.id },
  });
  assert.deepEqual(
    parseJobTimeline(reported?.timing).client,
    preview,
    "PATCH persists browser preview timing on the job",
  );
  assert.equal(
    parseJobTimeline(reported?.timing).compiler?.publishedAt,
    timeline.compiler?.publishedAt,
    "Browser timing merges without replacing compiler timing",
  );
  const history = v.parse(
    compileHistorySchema,
    await (
      await mf.dispatchFetch(
        `${(await mf.ready).origin}/api/compile/${original.projectId}?history=1`,
        { headers: { Cookie: cookies.get(original.userId) ?? "" } },
      )
    ).json(),
  );
  assert.equal(history.jobs[0]?.id, original.id);
  assert.equal(history.jobs[0]?.timing.client?.notifiedMs, 350);
  const logResponse = await mf.dispatchFetch(
    `${(await mf.ready).origin}/api/compile/${original.projectId}?job=${original.id}&log=1`,
    { headers: { Cookie: cookies.get(original.userId) ?? "" } },
  );
  assert.deepEqual(await logResponse.json(), {
    id: original.id,
    status: "succeeded",
    log: "compiled",
  });
  // The job record keeps what the compiler read in the whole log, and the status
  // route returns it.
  const diagnosed = await mf.dispatchFetch(
    `${(await mf.ready).origin}/api/compile/${original.projectId}?job=${original.id}`,
    { headers: { Cookie: cookies.get(original.userId) ?? "" } },
  );
  const diagnosedJob = v.parse(
    v.looseObject({
      diagnostics: v.unknown(),
      omittedDiagnostics: v.unknown(),
    }),
    await diagnosed.json(),
  );
  assert.deepEqual(diagnosedJob.diagnostics, [diagnostic]);
  assert.deepEqual(diagnosedJob.omittedDiagnostics, { "bad-box": 3 });
  assert.deepEqual(
    (await db.query.projectJob.findFirst({ where: { id: original.id } }))
      ?.diagnostics,
    [diagnostic],
  );
  // A job from before the compiler read logs has none, which isn't an empty list.
  const olderId = crypto.randomUUID();
  await db.insert(projectJob).values({
    id: olderId,
    projectId: original.projectId,
    status: "succeeded",
    sizeBytes: 0n,
    log: "older",
  });
  const legacy = await mf.dispatchFetch(
    `${(await mf.ready).origin}/api/compile/${original.projectId}?job=${olderId}`,
    { headers: { Cookie: cookies.get(original.userId) ?? "" } },
  );
  const legacyJob = (await legacy.json()) as Record<string, unknown>;
  assert.equal(legacyJob.status, "succeeded");
  assert.equal("diagnostics" in legacyJob, false);
  const conflict = { error: "Compilation ID already used" };
  const changedPayload = await submit({
    ...original,
    body: { mainFile: "other.tex" },
  });
  assert.equal(changedPayload.status, 409);
  assert.deepEqual(await changedPayload.json(), conflict);
  const changedHeaders: Array<Record<string, string>> = [
    { "X-Clean-Build": "1" },
    { "X-Source-Metadata": "changed" },
    { "X-Editor-Id": crypto.randomUUID(), "X-Editor-Sequence": "1" },
  ];
  for (const headers of changedHeaders)
    assert.equal((await submit({ ...original, headers })).status, 409);

  const other = await fixture();
  const collision = await submit({ ...other, id: original.id });
  assert.equal(collision.status, 409);
  assert.deepEqual(await collision.json(), conflict);
  const otherProject = await createProject({
    db,
    ownerId: original.userId,
    data: { id: crypto.randomUUID(), name: "Different project" },
  });
  assert.equal(
    (await submit({ ...original, projectId: otherProject.id })).status,
    409,
  );
  assert.equal(
    (await submit({ ...original, userId: other.userId })).status,
    404,
  );
  await db.insert(projectCollaborator).values({
    projectId: original.projectId,
    userId: other.userId,
    role: "editor",
  });
  const sharedCollision = await submit({ ...original, userId: other.userId });
  assert.equal(sharedCollision.status, 409);
  assert.deepEqual(await sharedCollision.json(), conflict);
  await db
    .delete(projectCollaborator)
    .where(eq(projectCollaborator.userId, other.userId));

  const legacyId = crypto.randomUUID();
  await db
    .insert(projectJob)
    .values({ id: legacyId, projectId: original.projectId, sizeBytes: 0n });
  assert.equal((await submit({ ...original, id: legacyId })).status, 409);
  assert.equal(submissions.length, 1, "Conflicts never reach the compiler");
  assert.deepEqual(
    await db.query.projectJob.findFirst({ where: { id: original.id } }),
    reported,
  );

  const lost = { ...(await fixture()), id: crypto.randomUUID() };
  loseResponse = true;
  const uncertain = await submit(lost);
  assert.equal(uncertain.status, 202);
  assert.equal(v.parse(accepted, await uncertain.json()).revision, undefined);
  const recovered = await submit(lost);
  assert.equal(recovered.status, 202);
  assert.equal(v.parse(accepted, await recovered.json()).id, lost.id);
  assert.equal(
    submissions.filter((request) => request.id === lost.id).length,
    1,
  );
  await completed(lost.projectId, lost.userId, lost.id);
  assert.equal(
    engineCalls,
    2,
    "Lost acceptance response must not duplicate a build",
  );

  const concurrent = { ...(await fixture()), id: crypto.randomUUID() };
  const submitting = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  beforeSubmit = async () => {
    submitting.resolve();
    await released.promise;
  };
  const leader = submit(concurrent);
  assert.equal(
    await Promise.race([
      submitting.promise.then(() => true),
      leader.then(() => false),
    ]),
    true,
    "Submission never reached compiler",
  );
  const followers = Array.from({ length: 4 }, () => submit(concurrent));
  released.resolve();
  const responses = await Promise.all([leader, ...followers]);
  beforeSubmit = async () => {};
  for (const response of responses) {
    assert.equal(response.status, 202, await response.clone().text());
    assert.equal(v.parse(accepted, await response.json()).id, concurrent.id);
  }
  assert.equal(
    submissions.filter((request) => request.id === concurrent.id).length,
    1,
  );
  assert.equal(
    (await db.query.projectJob.findMany({ where: { id: concurrent.id } }))
      .length,
    1,
  );
  await completed(concurrent.projectId, concurrent.userId, concurrent.id);
  assert.equal(engineCalls, 3, "Concurrent identical POSTs compile once");

  const assistant = await fixture();
  await db.insert(subscription).values({
    id: crypto.randomUUID(),
    referenceId: assistant.userId,
    plan: "pro",
    status: "active",
    stripeCustomerId: "cus_compile_assistant",
    stripeSubscriptionId: "sub_compile_assistant",
  });
  const bucket = await mf.getR2Bucket("SOURCES");
  const nodes = await db.query.projectNode.findMany({
    where: { projectId: assistant.projectId },
  });
  const root = nodes.find((node) => node.kind === "folder");
  const main = nodes.find((node) => node.name === "main.tex");
  assert(root && main);
  const sources = {
    "main.tex":
      "\\documentclass{article}\n\\begin{document}\n\\input{sections/body}\n\\end{document}",
    "sections/body.tex": "Saved section content.",
    "image.bin": { base64: "AAH/" },
    "empty.tex": "",
  };
  const sectionId = crypto.randomUUID();
  await db.insert(projectNode).values({
    id: sectionId,
    projectId: assistant.projectId,
    parentId: root.id,
    name: "sections",
    kind: "folder",
    sizeBytes: 0n,
  });
  const savedSources: { path: string; key: string; size: number }[] = [];
  for (const [path, content] of Object.entries(sources)) {
    const bytes =
      typeof content === "string"
        ? new TextEncoder().encode(content)
        : Buffer.from(content.base64, "base64");
    const objectKey = `projects/${assistant.projectId}/sources/${await hashSource(bytes)}`;
    await bucket.put(objectKey, bytes);
    savedSources.push({ path, key: objectKey, size: bytes.length });
    if (path === "main.tex")
      await db
        .update(projectNode)
        .set({ objectKey, sizeBytes: BigInt(bytes.length) })
        .where(eq(projectNode.id, main.id));
    else
      await db.insert(projectNode).values({
        projectId: assistant.projectId,
        parentId: path.includes("/") ? sectionId : root.id,
        name: path.split("/").at(-1) ?? path,
        kind: typeof content === "string" ? "text" : "binary",
        objectKey,
        sizeBytes: BigInt(bytes.length),
      });
  }
  // Saved sources: versioned by their immutable storage key.
  const mainKey = savedSources.find(
    (source) => source.path === "main.tex",
  )?.key;
  assert(mainKey);
  const sourceUrl = `${(await mf.ready).origin}/api/sources/${assistant.projectId}/${main.id}`;
  const readSource = (url: string, userId: string, headers = {}) =>
    mf.dispatchFetch(url, {
      headers: { Cookie: cookies.get(userId) ?? "", ...headers },
    });
  const fresh = await readSource(sourceUrl, assistant.userId);
  assert.equal(fresh.status, 200);
  assert.equal(await fresh.text(), sources["main.tex"]);
  assert.equal(fresh.headers.get("ETag"), `"${mainKey}"`);
  assert.equal(fresh.headers.get("Cache-Control"), "private, no-cache");
  assert.equal(
    fresh.headers.get("Content-Length"),
    String(sources["main.tex"].length),
  );
  const pinned = await readSource(
    `${sourceUrl}?v=${encodeURIComponent(mainKey)}`,
    assistant.userId,
  );
  assert.equal(
    pinned.headers.get("Cache-Control"),
    "private, max-age=31536000, immutable",
  );
  await pinned.arrayBuffer();
  const revalidated = await readSource(sourceUrl, assistant.userId, {
    "If-None-Match": `"${mainKey}"`,
  });
  assert.equal(revalidated.status, 304);
  assert.equal(await revalidated.text(), "");
  const stranger = await fixture();
  const hidden = await readSource(sourceUrl, stranger.userId);
  assert.equal(hidden.status, 404);
  await hidden.arrayBuffer();

  const assistantMetadata = await getProjectMetadata({ db, ...assistant });
  const version = await projectMetadataVersion(assistantMetadata);
  async function assistantCompile(label: string, metadata?: string) {
    const start = submissions.length;
    const response = await mf.dispatchFetch(
      `${(await mf.ready).origin}/api/compile/${assistant.projectId}?assistant=1`,
      {
        method: "POST",
        headers: {
          Cookie: cookies.get(assistant.userId) ?? "",
          "Content-Type": "application/json",
          ...(metadata ? { "X-Source-Metadata": metadata } : {}),
        },
        body: JSON.stringify({ mainFile: "main.tex" }),
      },
    );
    assert.equal(response.status, 200, await response.clone().text());
    const job = v.parse(accepted, await response.json());
    const attempts = submissions.slice(start);
    assert.deepEqual(
      attempts.map((attempt) => attempt.status),
      [202],
      label,
    );
    assert.deepEqual(
      v.parse(buildInput, attempts[0]?.body),
      { engine: "pdflatex", mainFile: "main.tex", version },
      `${label}: build the saved project's version`,
    );
    await completed(assistant.projectId, assistant.userId, job.id);
    const sentJob = compiler.requests.at(-1)?.job;
    assert.ok(sentJob, `${label}: the compiler is sent a job`);
    const { sourceDateEpoch: _, ...sent } = sentJob;
    assert.deepEqual(
      {
        ...sent,
        sources: sent?.sources?.toSorted((a, b) =>
          a.path.localeCompare(b.path),
        ),
      },
      {
        projectId: assistant.projectId,
        engine: "pdflatex",
        mainFile: "main.tex",
        sources: savedSources.toSorted((a, b) => a.path.localeCompare(b.path)),
      },
      `${label}: the compiler is sent the saved project's sources`,
    );
  }
  await assistantCompile("first assistant compile");
  await assistantCompile(
    "later assistant compile with inherited metadata",
    version,
  );
  // Clearing the coordinator drops its builds, just like the 30-day wipe.
  assert.equal(
    (
      await mf.dispatchFetch(
        `${(await mf.ready).origin}/api/compile/${assistant.projectId}?wipe=1`,
      )
    ).status,
    204,
  );
  await assistantCompile("assistant compile after build wipe", version);
  // Opening a project prewarms the compiler with the saved sources, which the
  // compiler cannot list itself.
  const warmed = await fixture();
  const warmedSources = await readSourceTree(db, warmed.projectId).then(
    async (tree) => (await tree!.snapshot()).sources,
  );
  assert(warmedSources.length > 0);
  const warmedPrewarm = await mf.dispatchFetch(
    `${(await mf.ready).origin}/api/compile/${warmed.projectId}?prewarm=1&mainFile=main.tex`,
    { method: "POST", headers: { Cookie: cookies.get(warmed.userId) ?? "" } },
  );
  assert.equal(warmedPrewarm.status, 202, await warmedPrewarm.clone().text());
  const prewarmDeadline = Date.now() + 10_000;
  while (!compiler.prewarms.some((job) => job.projectId === warmed.projectId)) {
    assert(Date.now() < prewarmDeadline, "The compiler was never prewarmed");
    await Bun.sleep(10);
  }
  assert.deepEqual(
    compiler.prewarms.find((job) => job.projectId === warmed.projectId),
    {
      projectId: warmed.projectId,
      engine: "pdflatex",
      mainFile: "main.tex",
      sources: warmedSources,
    },
    "The prewarm lists the saved sources",
  );
  // A project over the file limit is refused before the compiler is asked.
  const crowded = await fixture();
  const crowdedRoot = (
    await db.query.projectNode.findMany({
      where: { projectId: crowded.projectId },
    })
  ).find((node) => node.kind === "folder");
  assert(crowdedRoot);
  await db.insert(projectNode).values(
    Array.from({ length: maxProjectFiles }, (_, index) => ({
      projectId: crowded.projectId,
      parentId: crowdedRoot.id,
      name: `part-${index}.tex`,
      kind: "text" as const,
      sizeBytes: 0n,
    })),
  );
  const compilesBefore = compiler.requests.length;
  const crowdedSubmission = await submit({
    ...crowded,
    id: crypto.randomUUID(),
  });
  assert.deepEqual(
    [
      crowdedSubmission.status,
      ((await crowdedSubmission.json()) as { error?: string }).error,
    ],
    [422, projectFileLimitMessage],
    "Projects over the file limit are refused by the Worker",
  );
  assert.equal(compiler.requests.length, compilesBefore);
  assert.equal(
    engineCalls,
    5,
    "Unchanged sources short-circuit on matching digest; build wipe compiles again",
  );

  // Share links: anonymous guests read builds with a view link's token in the
  // share cookie, never compile, and lose access when the link is revoked.
  // Comment and edit links need an account.
  await assert.rejects(
    createShareLink({
      db,
      userId: other.userId,
      data: { projectId: original.projectId, role: "viewer" },
    }),
    /Project not found|manage/,
    "Only the owner creates share links",
  );
  const viewLink = await createShareLink({
    db,
    userId: original.userId,
    data: { projectId: original.projectId, role: "viewer" },
  });
  const otherViewLink = await createShareLink({
    db,
    userId: original.userId,
    data: { projectId: original.projectId, role: "viewer" },
  });
  const commentLink = await createShareLink({
    db,
    userId: original.userId,
    data: { projectId: original.projectId, role: "commenter" },
  });
  const anonymous = async (
    token: string | null,
    query: string,
    init?: { method: string; headers: Record<string, string>; body: string },
  ) =>
    mf.dispatchFetch(
      `${(await mf.ready).origin}/api/compile/${original.projectId}?${query}`,
      {
        ...init,
        headers: {
          ...init?.headers,
          ...(token
            ? { Cookie: `${shareCookieName(original.projectId)}=${token}` }
            : {}),
        },
      },
    );
  const snapshotResponse = await anonymous(viewLink.token, "");
  assert.equal(
    snapshotResponse.status,
    200,
    await snapshotResponse.clone().text(),
  );
  const sharedSnapshot = v.parse(
    buildSnapshotSchema,
    await snapshotResponse.json(),
  );
  const sharedPdf = sharedSnapshot.artifacts?.files.find(
    (file) => file.path === sharedSnapshot.artifacts?.pdf,
  );
  assert(sharedPdf, "The latest build has a PDF");
  const readsBefore = coordinatorReads;
  const pdf = await anonymous(
    viewLink.token,
    `file=${encodeURIComponent(sharedPdf.path)}&version=${encodeURIComponent(sharedPdf.key)}`,
  );
  assert.equal(pdf.status, 200, "View links read the latest PDF");
  assert.equal(pdf.headers.get("Content-Type"), "application/pdf");
  assert.equal(
    pdf.headers.get("Cache-Control"),
    "private, max-age=31536000, immutable",
  );
  assert.equal(await pdf.text(), "%PDF-compile-route-test");
  const unversioned = await anonymous(
    viewLink.token,
    `file=${encodeURIComponent(sharedPdf.path)}`,
  );
  assert.equal(unversioned.headers.get("Cache-Control"), "no-store");
  await unversioned.body?.cancel();
  assert.equal(
    coordinatorReads,
    readsBefore + 1,
    "Only the unversioned read asks the coordinator",
  );
  const artifact = await anonymous(
    viewLink.token,
    `job=${original.id}&artifact=pdf`,
  );
  assert.equal(artifact.status, 200);
  assert.equal(
    artifact.headers.get("Cache-Control"),
    "private, max-age=31536000, immutable",
  );
  assert.equal(await artifact.text(), "%PDF-compile-route-test");
  assert.equal(
    coordinatorReads,
    readsBefore + 1,
    "A finished build's PDF is read from storage, not the coordinator",
  );
  // Another project's saved output, even one that exists, or no output at all.
  const otherKey = sharedPdf.key.replace(original.projectId, otherProject.id);
  await (await mf.getR2Bucket("BUILD_ARTIFACTS")).put(otherKey, "%PDF-other");
  for (const query of [
    `file=${encodeURIComponent(sharedPdf.path)}&version=${encodeURIComponent(otherKey)}`,
    `file=other.pdf&version=${encodeURIComponent(sharedPdf.key)}`,
    `file=main.pdf&version=${encodeURIComponent(`projects/${original.projectId}/sources/x`)}`,
  ]) {
    const response = await anonymous(viewLink.token, query);
    assert.equal(response.status, 404, query);
    await response.body?.cancel();
  }
  assert.equal(
    (await anonymous(viewLink.token, `job=${original.id}`)).status,
    200,
  );
  assert.equal((await anonymous(viewLink.token, "history=1")).status, 200);
  assert.equal(
    (
      await anonymous(viewLink.token, "", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(compileRequest),
      })
    ).status,
    404,
    "Share links cannot compile",
  );
  assert.equal(
    (await anonymous(commentLink.token, "")).status,
    401,
    "Comment links need an account",
  );
  assert.equal(
    (await anonymous(null, `share=${viewLink.token}`)).status,
    401,
    "A token in the URL is not a credential",
  );
  const elsewhere = await createShareLink({
    db,
    userId: original.userId,
    data: { projectId: otherProject.id, role: "viewer" },
  });
  assert.equal(
    (await anonymous(elsewhere.token, "")).status,
    401,
    "A link only opens its own project",
  );
  await db.transaction(async (tx) => {
    const read = await lockProject({
      tx,
      projectId: original.projectId,
      userId: sharePrincipal(viewLink.id),
      access: "read",
    });
    assert.equal(read.canWrite, false);
    assert.equal(read.guest, true);
    await assert.rejects(
      lockProject({
        tx,
        projectId: original.projectId,
        userId: sharePrincipal(viewLink.id),
      }),
      /Project not found/,
      "Share-link guests never write",
    );
    await assert.rejects(
      lockProject({
        tx,
        projectId: original.projectId,
        userId: sharePrincipal(commentLink.id),
        access: "read",
      }),
      /Project not found/,
      "Anonymous guests cannot use comment links",
    );
  });
  const shared = await getSharedProject({
    db,
    token: viewLink.token,
    projectId: original.projectId,
  });
  assert(shared && shared.nodes.length > 0, "View links list the sources");
  assert.equal(
    await getSharedProject({
      db,
      token: commentLink.token,
      projectId: original.projectId,
    }),
    null,
  );
  await revokeShareLink({
    db,
    userId: original.userId,
    data: { projectId: original.projectId, linkId: viewLink.id },
  });
  assert.equal(
    (await anonymous(viewLink.token, "")).status,
    401,
    "Revoked links stop working",
  );
  assert.equal((await anonymous(otherViewLink.token, "")).status, 200);
  assert.deepEqual(
    (
      await listShareLinks({
        db,
        userId: original.userId,
        projectId: original.projectId,
      })
    ).links.map((link) => link.id),
    [otherViewLink.id, commentLink.id],
  );

  const pruned = await fixture();
  const hourAgo = Date.now() - 60 * 60_000;
  const olderJobs = (count: number, start: number) =>
    Array.from({ length: count }, (_, index) => ({
      projectId: pruned.projectId,
      status: "failed" as const,
      sizeBytes: 0n,
      createdAt: new Date(start + index),
      timing: { web: { receivedAt: new Date().toISOString() } },
    }));
  const expired = await db
    .insert(projectJob)
    .values(olderJobs(3, Date.now() - timelineRetentionMs - 60_000))
    .returning({ id: projectJob.id });
  await db
    .insert(projectJob)
    .values(olderJobs(compileHistoryLimit + 2, hourAgo));
  const prunedId = crypto.randomUUID();
  assert.equal((await submit({ ...pruned, id: prunedId })).status, 202);
  await completed(pruned.projectId, pruned.userId, prunedId);
  const readTimelines = () =>
    db.query.projectJob.findMany({
      columns: { id: true, timing: true },
      where: { projectId: pruned.projectId },
    });
  // Polling can observe the terminal row before pruning finishes.
  let timelines = await readTimelines();
  for (
    let attempt = 0;
    attempt < 100 &&
    timelines.some(
      (row) => expired.some(({ id }) => id === row.id) && row.timing !== null,
    );
    attempt++
  ) {
    await Bun.sleep(25);
    timelines = await readTimelines();
  }
  assert.equal(timelines.length, compileHistoryLimit + 6);
  assert.equal(
    timelines.filter((row) => row.timing !== null).length,
    compileHistoryLimit + 3,
    "Compiles from the last day keep a timeline beyond the recent few",
  );
  assert(
    expired.every(
      ({ id }) => timelines.find((row) => row.id === id)?.timing === null,
    ),
    "Older compiles lose their timeline",
  );
  assert.notEqual(timelines.find((row) => row.id === prunedId)?.timing, null);

  const historyRequest = async (query: string) =>
    mf.dispatchFetch(
      `${(await mf.ready).origin}/api/compile/${pruned.projectId}?history=1${query}`,
      { headers: { Cookie: cookies.get(pruned.userId) ?? "" } },
    );
  const listed = async (query: string) => {
    const response = await historyRequest(query);
    assert.equal(response.status, 200);
    return v.parse(compileHistorySchema, await response.json());
  };
  const recent = await listed("");
  assert.equal(recent.jobs.length, compileHistoryLimit);
  assert.equal(recent.truncated, true);
  const opened = await listed(`&${sessionHistoryParam}=30000`);
  assert.deepEqual(
    opened.jobs.map((job) => job.id),
    [prunedId],
    "Session history lists only compiles since the editor opened",
  );
  assert.equal(opened.truncated, false);
  const longSession = await listed(
    `&${sessionHistoryParam}=${2 * 60 * 60_000}`,
  );
  assert.equal(
    longSession.jobs.length,
    compileHistoryLimit + 3,
    "Session history is not capped at the recent few",
  );
  assert(longSession.jobs.every((job) => job.timing.web));
  assert.equal(
    (await historyRequest(`&${sessionHistoryParam}=-1`)).status,
    400,
  );

  await db.delete(session).where(eq(session.userId, original.userId));
  assert.equal(
    (await submit(original)).status,
    401,
    "Retry still requires a valid session",
  );
  // A source-change notification after a build marks it stale, while an
  // untouched build stays up to date.
  const changed = { ...(await fixture()), id: crypto.randomUUID() };
  assert.equal((await submit(changed)).status, 202);
  await completed(changed.projectId, changed.userId, changed.id);
  assert.equal(
    (
      await mf.dispatchFetch(
        `${(await mf.ready).origin}/api/compile/${changed.projectId}?changed=1`,
        {
          method: "POST",
          headers: {
            Cookie: cookies.get(changed.userId) ?? "",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            editorId: crypto.randomUUID(),
            sequence: 1,
          }),
        },
      )
    ).status,
    200,
  );
  const unchanged = { ...(await fixture()), id: crypto.randomUUID() };
  assert.equal((await submit(unchanged)).status, 202);
  await completed(unchanged.projectId, unchanged.userId, unchanged.id);
  for (const [{ projectId, userId }, stale] of [
    [changed, true],
    [unchanged, false],
  ] as const) {
    const response = await mf.dispatchFetch(
      `${(await mf.ready).origin}/api/compile/${projectId}`,
      { headers: { Cookie: cookies.get(userId) ?? "" } },
    );
    assert.equal(
      v.parse(v.object({ stale: v.boolean() }), await response.json()).stale,
      stale,
    );
  }

  // The route compiles with the engine the saved project chooses, whatever the
  // browser sends: its texfolia.toml, else the default.
  const lua = { ...(await fixture()), id: crypto.randomUUID() };
  const luaSubmission = await submit({
    ...lua,
    body: { ...compileRequest, engine: "xelatex" },
  });
  assert.equal(luaSubmission.status, 202, await luaSubmission.clone().text());
  await completed(lua.projectId, lua.userId, lua.id);
  assert.equal(compiler.requests.at(-1)?.job.projectId, lua.projectId);
  assert.equal(compiler.requests.at(-1)?.job.engine, "pdflatex");

  const configured = { ...lua, id: crypto.randomUUID() };
  const configBytes = new TextEncoder().encode(
    '# Saved settings\n[compile]\nengine = "xelatex"\nmain = "main.tex"\n',
  );
  const configKey = `projects/${lua.projectId}/sources/${await hashSource(configBytes)}`;
  await (await mf.getR2Bucket("SOURCES")).put(configKey, configBytes);
  const luaRoot = await db.query.projectNode.findFirst({
    where: { projectId: lua.projectId, kind: "folder" },
  });
  assert(luaRoot);
  await db.insert(projectNode).values({
    projectId: lua.projectId,
    parentId: luaRoot.id,
    name: "texfolia.toml",
    kind: "text",
    objectKey: configKey,
    sizeBytes: BigInt(configBytes.length),
  });
  // The app tells the coordinator when it adds a file.
  await mf.dispatchFetch(
    `${(await mf.ready).origin}/api/compile/${lua.projectId}?tree=1`,
    { method: "POST" },
  );
  const configuredSubmission = await submit({
    ...configured,
    body: { ...compileRequest, engine: "pdflatex" },
  });
  assert.equal(
    configuredSubmission.status,
    202,
    await configuredSubmission.clone().text(),
  );
  await completed(configured.projectId, configured.userId, configured.id);
  assert.equal(compiler.requests.at(-1)?.job.projectId, lua.projectId);
  assert.equal(
    compiler.requests.at(-1)?.job.engine,
    "xelatex",
    "The saved texfolia.toml chooses the engine",
  );
  // The engine is cached in Postgres keyed by config objectKey, so subsequent
  // builds do not need a serial R2 GET of texfolia.toml.
  const cachedProject = await db.query.project.findFirst({
    columns: { engine: true, mainFile: true, engineConfigKey: true },
    where: { id: lua.projectId },
  });
  assert.deepEqual(cachedProject, {
    engine: "xelatex",
    mainFile: "main.tex",
    engineConfigKey: configKey,
  });
  await (await mf.getR2Bucket("SOURCES")).delete(configKey);
  await db.insert(subscription).values({
    id: crypto.randomUUID(),
    plan: "pro",
    referenceId: lua.userId,
    status: "active",
  });
  await mf.dispatchFetch(
    `${(await mf.ready).origin}/api/compile/${lua.projectId}?forget-plan=${lua.userId}`,
    { method: "POST" },
  );
  const cachedRun = { ...lua, id: crypto.randomUUID() };
  const cachedSubmission = await submit({
    ...cachedRun,
    headers: { "X-Clean-Build": "1" },
    body: { ...compileRequest, engine: "pdflatex" },
  });
  assert.equal(
    cachedSubmission.status,
    202,
    await cachedSubmission.clone().text(),
  );
  await completed(cachedRun.projectId, cachedRun.userId, cachedRun.id);
  assert.equal(
    compiler.requests.at(-1)?.job.engine,
    "xelatex",
    "Subsequent compiles reuse the Postgres-cached engine without reading R2",
  );
  // A file added without telling the coordinator: the tab's view of the
  // tree differs from the cached one, so the build reads the tree again.
  const extraBytes = new TextEncoder().encode("Unannounced.");
  const extraKey = `projects/${lua.projectId}/sources/${await hashSource(extraBytes)}`;
  await (await mf.getR2Bucket("SOURCES")).put(extraKey, extraBytes);
  await db.insert(projectNode).values({
    projectId: lua.projectId,
    parentId: luaRoot.id,
    name: "extra.tex",
    kind: "text",
    objectKey: extraKey,
    sizeBytes: BigInt(extraBytes.length),
  });
  const tabView = await getProjectMetadata({
    db,
    projectId: lua.projectId,
    userId: lua.userId,
  });
  const unannounced = { ...lua, id: crypto.randomUUID() };
  const unannouncedSubmission = await submit({
    ...unannounced,
    headers: {
      "X-Source-Metadata": await projectMetadataVersion({
        ...tabView,
        textSource: "live",
      }),
    },
  });
  assert.equal(unannouncedSubmission.status, 202);
  await completed(unannounced.projectId, unannounced.userId, unannounced.id);
  assert(
    compiler.requests
      .at(-1)
      ?.job.sources?.some((source) => source.path === "extra.tex"),
    "A tab that knows a newer tree makes the build read it",
  );
  await mf.dispose();
  mf = new Miniflare({
    ...workerdOptions(),
    resourcePersistencePath: join(directory, "prepaid"),
  });
  const metered = { ...(await fixture()), id: crypto.randomUUID() };
  const periodStart = new Date(Date.now() - 86_400_000);
  await db.insert(subscription).values({
    id: crypto.randomUUID(),
    referenceId: metered.userId,
    plan: "pro",
    status: "active",
    periodStart,
    periodEnd: new Date(Date.now() + 86_400_000),
  });
  const earlierBuilds = "earlier-builds";
  // Earlier builds used all but 2 ms of Pro's included compile time.
  const includedMs = BigInt(
    Math.round(plans.pro.limits.included.compileHours * Number(msPerHour)),
  );
  await db
    .insert(prepaidAccount)
    .values({ referenceId: metered.userId, organization: false });
  await db.insert(prepaidUsage).values({
    id: `compile:${crypto.randomUUID()}`,
    referenceId: metered.userId,
    sourceId: earlierBuilds,
    meter: "compile",
    periodStart,
    includedUnits: includedMs,
    reservedUnits: 0n,
    heldNanos: 0n,
    usedUnits: includedMs - 2n,
    overageUnits: 0n,
    debitedNanos: 0n,
  });
  const key = await createCompileKey(
    db,
    metered.userId,
    "Prepaid compile fixture",
  );
  assert.equal((await submit(metered)).status, 202);
  await completed(metered.projectId, metered.userId, metered.id);

  async function waitForSettlements(count: number) {
    for (let retry = 0; retry < 100; retry++) {
      const rows = await db.query.prepaidUsage.findMany({
        where: {
          referenceId: metered.userId,
          meter: "compile",
          usedUnits: { isNotNull: true },
        },
      });
      const settled = rows.filter((row) => row.sourceId !== earlierBuilds);
      if (settled.length === count) return settled;
      await Bun.sleep(25);
    }
    assert.fail(
      "Compile usage did not settle through the Durable Object alarm",
    );
  }

  const [webUse] = await waitForSettlements(1);
  assert.equal(webUse?.sourceId, metered.id);
  assert.equal(webUse.usedUnits, 1n);
  const inline = async () =>
    mf.dispatchFetch(`${(await mf.ready).origin}/api/v1/compile`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        mainFile: "main.tex",
        files: [{ path: "main.tex", content: "eA==" }],
      }),
    });
  const api = await inline();
  assert.equal(api.status, 422, await api.clone().text());
  await api.body?.cancel();
  assert.deepEqual(
    (await waitForSettlements(2)).map((row) => row.usedUnits),
    [1n, 1n],
  );
  const refused = await inline();
  assert.equal(refused.status, 402, await refused.clone().text());
  assert.match(await refused.text(), /insufficient prepaid credit/i);
  assert.equal(
    (await submit({ ...metered, id: crypto.randomUUID() })).status,
    402,
  );
  const existingPdf = await mf.dispatchFetch(
    `${(await mf.ready).origin}/api/compile/${metered.projectId}?file=main.pdf`,
    {
      headers: { Cookie: cookies.get(metered.userId) ?? "" },
    },
  );
  assert.equal(existingPdf.status, 200);
  assert((await existingPdf.arrayBuffer()).byteLength > 0);
  console.info(
    "Compile route passed: identical and completed retries, payload/header/project/user conflicts, legacy IDs, lost responses, concurrent POSTs, assistant compiles of the saved project before and after a build wipe, share links (view guests by cookie only, comment links need an account, no writes, revocation), persisted compile timelines with pruning, session history, Postgres reconciliation, stale builds, the engine the saved texfolia.toml chooses, and a tree change the coordinator missed, prewarms that list the saved sources, and the file limit",
  );
} finally {
  for (const id of cookies.keys()) await db.delete(user).where(eq(user.id, id));
  await db.$client.end();
  await mf.dispose();
  await served.stop();
  await rm(directory, { recursive: true, force: true });
}
