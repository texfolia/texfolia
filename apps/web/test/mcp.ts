import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  type CallToolResult,
  Client,
  discoverOAuthServerInfo,
  exchangeAuthorization,
  type FetchLike,
  refreshAuthorization,
  registerClient,
  startAuthorization,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import {
  jwks,
  member,
  organization,
  project,
  projectCollaborator,
  rateLimit,
  session,
  user,
} from "@texfolia/db/schema";
import { eq } from "drizzle-orm";
import { Miniflare } from "miniflare";
import * as v from "valibot";

import {
  disconnectApp,
  listConnectedApps,
} from "../src/lib/mcp/connected-apps.server";
import { createProject } from "../src/lib/projects/projects.server";
import { withBuildsFixture } from "./builds/miniflare";
import {
  authFixtureBindings,
  bundleWorkerdModules,
  signSessionCookieHeader,
} from "./harness";
import { testDatabase } from "./test-database";

// A client discovers, registers, signs in, consents and calls tools the way an
// MCP client does, against the app's real auth, access checks, Postgres, R2 and
// collaboration rooms. Only the build coordinator is a fixture.
const { connectionString, db } = await testDatabase();
const directory = await mkdtemp(join(tmpdir(), "texfolia-mcp-"));
const secret = "mcp-integration-secret-not-for-production";
const base = "http://localhost";
const mcpUrl = new URL("/mcp", base);
const redirectUri = "http://127.0.0.1:43210/callback";
const pdf = new TextEncoder().encode("%PDF-1.7\nfixture\n%%EOF\n");
const synctex = new Uint8Array([
  0x1f, 0x8b, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00,
]);
const compiled = new Set<string>();
const warning = {
  severity: "warning",
  kind: "undefined-reference",
  source: "tex",
  message: "Reference `fig:plot' on page 1 undefined",
  path: "main.tex",
  line: 3,
};
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const mf = new Miniflare({
  ...withBuildsFixture(
    {
      modules: await bundleWorkerdModules(
        new URL("./mcp/worker.ts", import.meta.url),
      ),
      compatibilityDate: "2026-10-31",
      compatibilityFlags: ["nodejs_compat", "enable_nodejs_fs_module"],
      hyperdrives: { HYPERDRIVE: connectionString },
      durableObjects: {
        COLLABORATION: { className: "ProjectCollaboration", useSQLite: true },
      },
      r2Buckets: ["SOURCES", "BUILD_ARTIFACTS"],
      queueProducers: { BACKGROUND: "background" },
      ratelimits: {
        MCP_REQUESTS: {
          namespace_id: "4961",
          simple: { limit: 1000, period: 60 },
        },
        MCP_PROJECT_CREATES: {
          namespace_id: "4963",
          simple: { limit: 5, period: 60 },
        },
        // Lower than production's 20, so the suite can reach it.
        MCP_COMPILES: {
          namespace_id: "4965",
          simple: { limit: 3, period: 60 },
        },
      },
      bindings: {
        BETTER_AUTH_SECRET: secret,
        BETTER_AUTH_URL: base,
        STRIPE_SECRET_KEY: "sk_test_mcp_fixture",
        ...authFixtureBindings,
      },
    },
    async (request) => {
      const path = new URL(request.url).pathname;
      // Finished PDFs and SyncTeX files are read from storage by the key the job names.
      const pdfKey = (id: string) =>
        `projects/${path.split("/")[2]}/builds/${id}/main.pdf`;
      const synctexKey = (id: string) =>
        `projects/${path.split("/")[2]}/builds/${id}/main.synctex.gz`;
      if (path.endsWith("/changed")) return new Response(null, { status: 204 });
      if (path.endsWith("/compile")) {
        const id = request.headers.get("X-Compilation-Id");
        assert(id);
        const bucket = await mf.getR2Bucket("BUILD_ARTIFACTS");
        await bucket.put(pdfKey(id), pdf);
        await bucket.put(synctexKey(id), synctex);
        compiled.add(id);
        return Response.json({ revision: 1 }, { status: 202 });
      }
      if (path.includes("/jobs/")) {
        const id = path.split("/").at(-1) ?? "";
        return compiled.has(id)
          ? Response.json({
              id,
              revision: 1,
              createdAt: new Date().toISOString(),
              status: "succeeded",
              log: "Output written on output.pdf (1 page).",
              diagnostics: [warning],
              objectKey: pdfKey(id),
              sizeBytes: pdf.byteLength,
            })
          : new Response(null, { status: 404 });
      }
      if (path.includes("/compilations/")) return new Response(pdf);
      return Response.json({
        revision: 0,
        current: null,
        latestBuild: null,
        stale: false,
        artifacts: null,
      });
    },
  ),
  resourcePersistencePath: directory,
});

const origin = (await mf.ready).origin;

/** Requests to http://localhost, the app's URL here, reach the Worker. */
const fetchFn: FetchLike = async (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  assert.equal(url.origin, base, `Unexpected request to ${url.href}`);
  const response = await mf.dispatchFetch(
    `${origin}${url.pathname}${url.search}`,
    {
      method: request.method,
      headers: [...request.headers.entries()],
      body: ["GET", "HEAD"].includes(request.method)
        ? undefined
        : await request.arrayBuffer(),
      redirect: "manual",
    },
  );
  const body = [101, 204, 205, 304].includes(response.status)
    ? null
    : await response.arrayBuffer();
  return new Response(body, {
    status: response.status,
    headers: [...response.headers.entries()],
  });
};

const createdUsers: string[] = [];
const createdOrganizations: string[] = [];

async function account(name: string) {
  const id = crypto.randomUUID();
  createdUsers.push(id);
  await db.insert(user).values({
    id,
    name,
    email: `${id}@example.com`,
    emailVerified: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  const token = crypto.randomUUID();
  await db.insert(session).values({
    id: crypto.randomUUID(),
    token,
    userId: id,
    expiresAt: new Date(Date.now() + 3600_000),
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  return { id, cookie: signSessionCookieHeader(secret, token) };
}

type Account = Awaited<ReturnType<typeof account>>;

/** One registered client: registration allows 5 a minute from one address. */
async function register() {
  const info = await discoverOAuthServerInfo(mcpUrl, { fetchFn });
  const metadata = info.authorizationServerMetadata;
  assert(metadata);
  const client = await registerClient(info.authorizationServerUrl, {
    metadata,
    clientMetadata: {
      client_name: "MCP test client",
      redirect_uris: [redirectUri],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    },
    fetchFn,
  });
  return { info, metadata, client };
}
let registration: ReturnType<typeof register> | undefined;

/** Discovery, registration, authorization, consent and the token exchange. */
async function connect(
  person: Account,
  {
    scope = "projects:read projects:write offline_access",
    grant,
    resource = mcpUrl,
  }: { scope?: string; grant?: string; resource?: URL | null } = {},
) {
  const { info, metadata, client } = await (registration ??= register());
  const { authorizationUrl, codeVerifier } = await startAuthorization(
    info.authorizationServerUrl,
    {
      metadata,
      clientInformation: client,
      redirectUrl: redirectUri,
      scope,
      state: "fixture-state",
      ...(resource && { resource }),
    },
  );
  const authorized = await fetchFn(authorizationUrl, {
    headers: { Cookie: person.cookie },
  });
  assert.equal(authorized.status, 302, await authorized.clone().text());
  const consentUrl = new URL(authorized.headers.get("Location") ?? "", base);
  assert.equal(consentUrl.pathname, "/oauth/consent");
  const consented = await fetchFn(`${base}/api/auth/oauth2/consent`, {
    method: "POST",
    headers: {
      Cookie: person.cookie,
      Origin: base,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      accept: true,
      ...(grant && { scope: grant }),
      oauth_query: consentUrl.search.slice(1),
    }),
  });
  assert.equal(consented.status, 200, await consented.clone().text());
  const { url } = v.parse(
    v.object({ url: v.string() }),
    await consented.json(),
  );
  const callback = new URL(url);
  const code = callback.searchParams.get("code");
  assert(code, url);
  return exchangeAuthorization(info.authorizationServerUrl, {
    metadata,
    clientInformation: client,
    authorizationCode: code,
    iss: callback.searchParams.get("iss") ?? undefined,
    codeVerifier,
    redirectUri,
    ...(resource && { resource }),
    fetchFn,
  });
}

async function mcp(accessToken: string) {
  const client = new Client({ name: "texfolia-mcp-test", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(mcpUrl, {
      fetch: fetchFn,
      requestInit: { headers: { Authorization: `Bearer ${accessToken}` } },
    }),
  );
  return client;
}

function text(result: unknown) {
  const { content } = result as CallToolResult;
  const first = content[0];
  assert(first?.type === "text");
  return first.text;
}

async function call(
  client: Client,
  name: string,
  args: Record<string, unknown>,
) {
  const result = await client.callTool({ name, arguments: args });
  return { result, text: text(result), error: result.isError === true };
}

async function ok(client: Client, name: string, args: Record<string, unknown>) {
  const { text: body, error } = await call(client, name, args);
  assert(!error, `${name} failed: ${body}`);
  return JSON.parse(body) as Record<string, unknown>;
}

async function denied(
  client: Client,
  name: string,
  args: Record<string, unknown>,
  message: RegExp,
) {
  const { text: body, error } = await call(client, name, args);
  assert(error, `${name} should fail`);
  assert.match(body, message);
}

/** A signed PDF link downloads the build's PDF without a session. */
async function assertPdf(url: string) {
  const response = await fetchFn(url);
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(response.headers.get("Content-Type"), "application/pdf");
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), pdf);
}

/** A signed SyncTeX link downloads the build's .synctex.gz without a session. */
async function assertSynctex(url: string) {
  const response = await fetchFn(url);
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(response.headers.get("Content-Type"), "application/gzip");
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), synctex);
}

const base64 = (value: Uint8Array | string) =>
  Buffer.from(value).toString("base64");

async function postMcp(headers: Record<string, string>) {
  return fetchFn(mcpUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...headers,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
}

try {
  // Earlier runs' counters would throttle this one, and other suites' signing
  // keys are encrypted with their own secrets.
  await db.delete(rateLimit);
  await db.delete(jwks);
  const owner = await account("Owner");
  const commenter = await account("Commenter");
  const viewer = await account("Viewer");
  const outsider = await account("Outsider");
  const created = await createProject({
    db,
    ownerId: owner.id,
    data: { id: crypto.randomUUID(), name: "MCP project" },
  });
  const projectId = created.id;
  await db.insert(projectCollaborator).values([
    { projectId, userId: commenter.id, role: "commenter" },
    { projectId, userId: viewer.id, role: "viewer" },
  ]);

  // Discovery documents.
  const resourceMetadata = await fetchFn(
    `${base}/.well-known/oauth-protected-resource/mcp`,
  );
  assert.equal(resourceMetadata.status, 200);
  const resourceDocument = v.parse(
    v.looseObject({
      resource: v.string(),
      authorization_servers: v.array(v.string()),
      scopes_supported: v.array(v.string()),
    }),
    await resourceMetadata.json(),
  );
  assert.equal(resourceDocument.resource, mcpUrl.href);
  assert.deepEqual(resourceDocument.authorization_servers, [
    `${base}/api/auth`,
  ]);
  assert.deepEqual(resourceDocument.scopes_supported, [
    "projects:read",
    "projects:write",
  ]);
  const serverMetadata = v.parse(
    v.looseObject({
      issuer: v.string(),
      registration_endpoint: v.string(),
      client_id_metadata_document_supported: v.literal(true),
    }),
    await (
      await fetchFn(`${base}/.well-known/oauth-authorization-server/api/auth`)
    ).json(),
  );
  assert.equal(serverMetadata.issuer, `${base}/api/auth`);

  // Session JWTs are never issued; they share the access tokens' signing key.
  const sessionJwt = await fetchFn(`${base}/api/auth/token`, {
    headers: { Cookie: owner.cookie },
  });
  assert.equal(sessionJwt.status, 404);

  // Without a token, the challenge points clients at the resource metadata.
  const anonymous = await postMcp({});
  assert.equal(anonymous.status, 401);
  assert.match(
    anonymous.headers.get("WWW-Authenticate") ?? "",
    /resource_metadata="http:\/\/localhost\/\.well-known\/oauth-protected-resource\/mcp"/,
  );
  const forged = await postMcp({ Authorization: "Bearer not-a-token" });
  assert.equal(forged.status, 401);

  // A token for another audience (no resource requested) is refused.
  const unbound = await connect(owner, { resource: null });
  const wrongResource = await postMcp({
    Authorization: `Bearer ${unbound.access_token}`,
  });
  assert.equal(wrongResource.status, 401);

  // A token without projects:read asks the client to step up.
  const offlineOnly = await connect(owner, { scope: "offline_access" });
  const insufficient = await postMcp({
    Authorization: `Bearer ${offlineOnly.access_token}`,
  });
  assert.equal(insufficient.status, 403);
  assert.match(
    insufficient.headers.get("WWW-Authenticate") ?? "",
    /insufficient_scope/,
  );

  // The editor: full access, and a refresh token.
  const ownerTokens = await connect(owner);
  assert(ownerTokens.refresh_token);
  const editor = await mcp(ownerTokens.access_token);
  const tools = new Set(
    (await editor.listTools()).tools.map((tool) => tool.name),
  );
  // The assistant's project tools, less its web research, plus MCP's own.
  assert.deepEqual([...tools].sort(), [
    "add_review_comment",
    "compile",
    "create_file",
    "create_project",
    "delete_file",
    "edit_file",
    "get_pdf",
    "git_checkout",
    "git_commit",
    "git_create_branch",
    "git_diff",
    "git_pull",
    "git_push",
    "git_status",
    "list_comments",
    "list_files",
    "list_findings",
    "list_organizations",
    "list_projects",
    "list_skills",
    "read_compile_logs",
    "read_file",
    "read_finding",
    "read_scratchpad",
    "rename_file",
    "reply_review_comment",
    "resolve_review_comment",
    "save_finding",
    "search_project",
    "write_files",
  ]);
  const listed = await ok(editor, "list_projects", {});
  assert.deepEqual(
    (listed.projects as { id: string; role: string }[]).map((row) => [
      row.id,
      row.role,
    ]),
    [[projectId, "editor"]],
  );
  await ok(editor, "create_file", {
    projectId,
    path: "chapters/intro.tex",
    content: "Texfolia keeps every comment anchored. Quote me here.\n",
  });
  const files = (await ok(editor, "list_files", { projectId })) as unknown as {
    path: string;
  }[];
  assert(files.some((file) => file.path === "chapters/intro.tex"));
  const read = await ok(editor, "read_file", {
    projectId,
    path: "chapters/intro.tex",
  });
  const edit = await ok(editor, "edit_file", {
    projectId,
    path: "chapters/intro.tex",
    version: read.version,
    edits: [{ oldText: "every comment", newText: "each comment" }],
  });
  assert.equal(edit.saved, true);
  assert.equal("context" in edit, false);
  await denied(
    editor,
    "edit_file",
    {
      projectId,
      path: "chapters/intro.tex",
      version: read.version,
      edits: [{ oldText: "each comment", newText: "an unsafe retry" }],
    },
    /File changed/,
  );
  const edited = await ok(editor, "read_file", {
    projectId,
    path: "chapters/intro.tex",
  });
  assert.match(String(edited.content), /each comment anchored/);

  // Compile, poll, then fetch the PDF.
  const submitted = await ok(editor, "compile", {
    projectId,
    mainFile: "chapters/intro.tex",
  });
  const jobId = String(submitted.id);
  assert(compiled.has(jobId));
  const logs = await ok(editor, "read_compile_logs", { projectId, jobId });
  assert.equal(logs.status, "succeeded");
  assert.deepEqual(logs.diagnostics, [warning]);
  assert.equal(logs.synctex, undefined);
  const pdfLink = await ok(editor, "get_pdf", { projectId });
  assert.equal(pdfLink.jobId, jobId);
  assert.equal(pdfLink.synctex, undefined);
  await assertPdf(String(pdfLink.url));
  const pdfWithSynctex = await ok(editor, "get_pdf", {
    projectId,
    includeSynctex: true,
  });
  const synctexFromGetPdf = pdfWithSynctex.synctex as {
    url: string;
    expiresAt: string;
  };
  assert(Date.parse(synctexFromGetPdf.expiresAt) > Date.now());
  await assertSynctex(synctexFromGetPdf.url);

  // The commenter can comment but not edit.
  const commenting = await mcp((await connect(commenter)).access_token);
  const thread = await ok(commenting, "add_review_comment", {
    projectId,
    path: "chapters/intro.tex",
    quote: "Quote me here.",
    body: "Is this anchored?",
  });
  await ok(commenting, "reply_review_comment", {
    projectId,
    commentThreadId: thread.commentThreadId,
    body: "A reply.",
  });
  await denied(
    commenting,
    "add_review_comment",
    { projectId, path: "chapters/intro.tex", quote: "e", body: "Ambiguous" },
    /exactly once/,
  );
  await denied(
    commenting,
    "edit_file",
    {
      projectId,
      path: "chapters/intro.tex",
      version: null,
      edits: [{ oldText: "Quote", newText: "Cite" }],
    },
    /role is commenter/,
  );
  for (let attempt = 0; attempt < 4; attempt++)
    await denied(commenting, "compile", { projectId }, /role is commenter/);

  // The viewer reads files and comments but writes neither.
  const viewing = await mcp((await connect(viewer)).access_token);
  const comments = await ok(viewing, "list_comments", { projectId });
  const threads = comments.threads as {
    path: string;
    quote: string;
    comments: { body: string }[];
  }[];
  assert.equal(threads.length, 1);
  assert.equal(threads[0]?.path, "chapters/intro.tex");
  assert.equal(threads[0]?.quote, "Quote me here.");
  assert.deepEqual(
    threads[0]?.comments.map((comment) => comment.body),
    ["Is this anchored?", "A reply."],
  );
  await ok(viewing, "read_file", { projectId, path: "chapters/intro.tex" });
  await denied(
    viewing,
    "reply_review_comment",
    { projectId, commentThreadId: thread.commentThreadId, body: "No" },
    /role is viewer/,
  );
  await denied(
    viewing,
    "resolve_review_comment",
    { projectId, commentThreadId: thread.commentThreadId },
    /role is viewer/,
  );
  // Viewers keep findings beside the project, as in the assistant.
  const finding = await ok(viewing, "save_finding", {
    projectId,
    kind: "research",
    title: "From MCP",
    summary: "Saved by a viewer's app.",
  });
  const findings = await ok(viewing, "list_findings", { projectId });
  assert(
    (findings.findings as { id: string }[]).some(
      (row) => row.id === finding.id,
    ),
  );
  await denied(
    viewing,
    "git_commit",
    { projectId, message: "No" },
    /role is viewer/,
  );
  await denied(
    viewing,
    "delete_file",
    { projectId, path: "chapters/intro.tex" },
    /role is viewer/,
  );

  // A token without projects:write offers no tools that change anything,
  // even to an editor.
  const readOnly = await mcp(
    (await connect(owner, { grant: "projects:read offline_access" }))
      .access_token,
  );
  const readOnlyTools = new Set(
    (await readOnly.listTools()).tools.map((tool) => tool.name),
  );
  for (const name of [
    "edit_file",
    "create_file",
    "rename_file",
    "delete_file",
    "compile",
    "add_review_comment",
    "save_finding",
    "git_commit",
  ])
    assert(!readOnlyTools.has(name), `${name} offered without write`);
  assert(readOnlyTools.has("git_status"));
  assert(readOnlyTools.has("read_file"));
  await assert.rejects(
    readOnly.callTool({
      name: "delete_file",
      arguments: { projectId, path: "chapters/intro.tex" },
    }),
    /Tool delete_file not found/,
  );
  await ok(readOnly, "read_file", { projectId, path: "chapters/intro.tex" });

  // Someone without access sees nothing.
  const stranger = await mcp((await connect(outsider)).access_token);
  assert.deepEqual((await ok(stranger, "list_projects", {})).projects, []);
  await denied(stranger, "list_files", { projectId }, /Project not found/);
  await denied(stranger, "get_pdf", { projectId }, /Project not found/);

  // Organization projects follow the member's organization role.
  const organizationId = crypto.randomUUID();
  createdOrganizations.push(organizationId);
  await db.insert(organization).values({
    id: organizationId,
    name: "MCP organization",
    slug: `mcp-${organizationId}`,
    createdAt: new Date(),
  });
  const orgMember = await account("Organization member");
  const orgAdmin = await account("Organization admin");
  await db.insert(member).values([
    {
      id: crypto.randomUUID(),
      organizationId,
      userId: orgMember.id,
      role: "member",
      createdAt: new Date(),
    },
    {
      id: crypto.randomUUID(),
      organizationId,
      userId: orgAdmin.id,
      role: "admin",
      createdAt: new Date(),
    },
  ]);
  const orgProject = await createProject({
    db,
    ownerId: orgAdmin.id,
    data: { id: crypto.randomUUID(), name: "Organization project" },
  });
  await db
    .update(project)
    .set({ ownerId: null, organizationId, organizationRole: "viewer" })
    .where(eq(project.id, orgProject.id));
  const orgViewing = await mcp((await connect(orgMember)).access_token);
  await ok(orgViewing, "list_files", { projectId: orgProject.id });
  await denied(
    orgViewing,
    "create_file",
    { projectId: orgProject.id, path: "notes.tex" },
    /role is viewer/,
  );
  const orgEditing = await mcp((await connect(orgAdmin)).access_token);
  await ok(orgEditing, "create_file", {
    projectId: orgProject.id,
    path: "notes.tex",
  });
  await denied(
    stranger,
    "list_files",
    { projectId: orgProject.id },
    /not found/,
  );

  // An agent starts with no project: it creates one, writes files in one
  // batch, compiles, and reads diagnostics and a signed PDF link.
  const agentAccount = await account("Agent");
  const agentToken = (await connect(agentAccount)).access_token;
  const agent = await mcp(agentToken);
  const agentTools = new Set(
    (await agent.listTools()).tools.map((tool) => tool.name),
  );
  for (const name of ["create_project", "write_files", "list_organizations"])
    assert(agentTools.has(name), `missing ${name}`);
  assert(!readOnlyTools.has("create_project"));
  assert(!readOnlyTools.has("write_files"));
  // Miniflare aligns rate limit windows to the wall clock. Start the burst of
  // creates below early in a minute, so it cannot straddle two windows.
  const intoMinute = Date.now() % 60_000;
  if (intoMinute > 40_000)
    await new Promise((resolve) => setTimeout(resolve, 60_100 - intoMinute));
  const blank = await ok(agent, "create_project", { name: "  Agent paper " });
  assert.equal(blank.name, "Agent paper");
  assert.equal(blank.organizationId, null);
  assert.deepEqual(blank.files, ["main.tex"]);
  const agentProject = String(blank.projectId);
  const written = await ok(agent, "write_files", {
    projectId: agentProject,
    files: [
      {
        path: "main.tex",
        content:
          "\\documentclass{article}\n\\begin{document}\nSee \\ref{fig:plot}.\n\\input{sections/intro}\n\\end{document}\n",
      },
      { path: "sections/intro.tex", content: "Hello.\n" },
      { path: "figures/plot.png", content: base64(png), encoding: "base64" },
      // A text file sent as base64 stays a text file.
      {
        path: "refs.bib",
        content: base64("@misc{a, title={A}}\n"),
        encoding: "base64",
      },
    ],
  });
  assert.deepEqual(written.files, [
    { path: "main.tex", status: "updated" },
    { path: "sections/intro.tex", status: "created" },
    { path: "figures/plot.png", status: "created" },
    { path: "refs.bib", status: "created" },
  ]);
  const agentFiles = (await ok(agent, "list_files", {
    projectId: agentProject,
  })) as unknown as { path: string; kind?: string }[];
  for (const expected of ["sections/intro.tex", "figures/plot.png", "refs.bib"])
    assert(
      agentFiles.some((file) => file.path === expected),
      `missing ${expected}`,
    );
  assert.match(
    String(
      (
        await ok(agent, "read_file", {
          projectId: agentProject,
          path: "refs.bib",
        })
      ).content,
    ),
    /@misc/,
  );
  // Writing the same content again stores nothing.
  const rewritten = await ok(agent, "write_files", {
    projectId: agentProject,
    files: [
      { path: "sections/intro.tex", content: "Hello.\n" },
      { path: "figures/plot.png", content: base64(png), encoding: "base64" },
    ],
  });
  assert.deepEqual(
    (rewritten.files as { status: string }[]).map((file) => file.status),
    ["unchanged", "unchanged"],
  );
  // Binary files are replaced in place.
  const replaced = await ok(agent, "write_files", {
    projectId: agentProject,
    files: [
      {
        path: "figures/plot.png",
        content: base64(new Uint8Array([...png, 0])),
        encoding: "base64",
      },
    ],
  });
  assert.deepEqual(replaced.files, [
    { path: "figures/plot.png", status: "updated" },
  ]);
  // Every path is checked before anything is written.
  await denied(
    agent,
    "write_files",
    {
      projectId: agentProject,
      files: [
        { path: "fresh.tex", content: "x" },
        { path: "main.tex/inner.tex", content: "x" },
      ],
    },
    /main\.tex is a file, not a folder/,
  );
  await denied(
    agent,
    "write_files",
    {
      projectId: agentProject,
      files: [{ path: "figures/plot.png", content: "text now" }],
    },
    /binary file exists/,
  );
  await denied(
    agent,
    "write_files",
    {
      projectId: agentProject,
      files: [{ path: "notes.tex", content: "!!", encoding: "base64" }],
    },
    /not valid base64/,
  );
  // Base64 brings a 3 MiB file to 4 MiB before the JSON envelope.
  const oversized = await fetchFn(mcpUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${agentToken}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "write_files",
        arguments: {
          projectId: agentProject,
          files: [
            {
              path: "figures/huge.png",
              content: base64(new Uint8Array(3 * 1024 * 1024)),
              encoding: "base64",
            },
          ],
        },
      },
    }),
  });
  assert.equal(oversized.status, 413, await oversized.text());
  assert(
    !(
      (await ok(agent, "list_files", {
        projectId: agentProject,
      })) as unknown as {
        path: string;
      }[]
    ).some(
      (file) => file.path === "fresh.tex" || file.path === "figures/huge.png",
    ),
  );
  // Others can't write to it.
  await denied(
    stranger,
    "write_files",
    { projectId: agentProject, files: [{ path: "x.tex", content: "x" }] },
    /Project not found/,
  );

  const agentCompile = await ok(agent, "compile", { projectId: agentProject });
  const agentJob = String(agentCompile.id);
  await denied(
    agent,
    "read_compile_logs",
    { projectId: agentProject, jobId },
    /Compile job not found/,
  );
  const agentLogs = await ok(agent, "read_compile_logs", {
    projectId: agentProject,
    jobId: agentJob,
    includeSynctex: true,
  });
  assert.equal(agentLogs.status, "succeeded");
  assert.deepEqual(agentLogs.diagnostics, [warning]);
  const link = agentLogs.pdf as { url: string; expiresAt: string };
  assert(Date.parse(link.expiresAt) > Date.now());
  await assertPdf(link.url);
  const agentSynctex = agentLogs.synctex as { url: string; expiresAt: string };
  assert(Date.parse(agentSynctex.expiresAt) > Date.now());
  await assertSynctex(agentSynctex.url);
  // A PDF signature does not open the SyncTeX route, and vice versa.
  assert.equal(
    (await fetchFn(link.url.replace("/api/pdf/", "/api/synctex/"))).status,
    404,
  );
  assert.equal(
    (await fetchFn(agentSynctex.url.replace("/api/synctex/", "/api/pdf/")))
      .status,
    404,
  );
  // A tampered link, or one for another build, is refused.
  const tampered = new URL(link.url);
  const signature = tampered.searchParams.get("signature") ?? "";
  tampered.searchParams.set(
    "signature",
    `${signature.startsWith("A") ? "B" : "A"}${signature.slice(1)}`,
  );
  assert.equal((await fetchFn(tampered.href)).status, 404);
  const otherJob = new URL(link.url.replace(agentJob, jobId));
  assert.equal((await fetchFn(otherJob.href)).status, 404);
  // Compiles are rate limited per user and app (3 a minute in this suite).
  await ok(agent, "compile", { projectId: agentProject });
  await ok(agent, "compile", { projectId: agentProject });
  await denied(
    agent,
    "compile",
    { projectId: agentProject },
    /Too many compiles/,
  );

  // Templates, starting files and repeated names.
  const fromTemplate = await ok(agent, "create_project", {
    name: "Agent paper",
    template: "article",
  });
  assert.equal(fromTemplate.name, "Agent paper (2)");
  assert((fromTemplate.files as string[]).includes("main.tex"));
  const fromFiles = await ok(agent, "create_project", {
    name: "From files",
    files: [
      { path: "paper.tex", content: "\\documentclass{article}" },
      { path: "img/a.png", content: base64(png), encoding: "base64" },
    ],
  });
  assert.deepEqual(fromFiles.files, ["paper.tex", "img/a.png"]);
  await denied(
    agent,
    "create_project",
    {
      name: "Both",
      template: "article",
      files: [{ path: "a.tex", content: "" }],
    },
    /either a template or files/,
  );
  await denied(
    agent,
    "create_project",
    { name: "Bad path", files: [{ path: "../escape.tex", content: "" }] },
    /files/,
  );
  // Not a member: refused, and nothing is created.
  await denied(
    agent,
    "create_project",
    { name: "Not mine", organizationId },
    /aren't a member/,
  );
  // Project creation is rate limited per user and app: 5 a minute.
  await denied(
    agent,
    "create_project",
    { name: "One too many" },
    /Too many new projects/,
  );
  const agentProjects = (
    (await ok(agent, "list_projects", {})).projects as { name: string }[]
  )
    .map((row) => row.name)
    .sort();
  assert.deepEqual(agentProjects, [
    "Agent paper",
    "Agent paper (2)",
    "From files",
  ]);

  // An organization member creates a project in the organization.
  assert.deepEqual(
    (
      (await ok(orgViewing, "list_organizations", {})).organizations as {
        id: string;
      }[]
    ).map((row) => row.id),
    [organizationId],
  );
  const orgCreated = await ok(orgViewing, "create_project", {
    name: "Organization project",
    organizationId,
  });
  assert.equal(orgCreated.organizationId, organizationId);
  // Organization names are unique within the organization, too.
  assert.equal(orgCreated.name, "Organization project (2)");
  const [orgRow] = await db
    .select({
      ownerId: project.ownerId,
      organizationId: project.organizationId,
    })
    .from(project)
    .where(eq(project.id, String(orgCreated.projectId)));
  assert.deepEqual(orgRow, { ownerId: null, organizationId });
  await agent.close();

  // Disconnecting an app in Settings ends its access at once: the unexpired
  // access token and the refresh token both stop working.
  const disconnecting = await account("Disconnecting");
  const tokens = await connect(disconnecting);
  assert(tokens.refresh_token);
  const { info, metadata, client } = await (registration ??= register());
  const refreshed = await refreshAuthorization(info.authorizationServerUrl, {
    metadata,
    clientInformation: client,
    refreshToken: tokens.refresh_token,
    resource: mcpUrl,
    fetchFn,
  });
  assert(refreshed.refresh_token);
  const [app] = await listConnectedApps(db, disconnecting.id);
  assert.deepEqual(
    app && { name: app.name, canWrite: app.canWrite, clientId: app.clientId },
    { name: "MCP test client", canWrite: true, clientId: client.client_id },
  );
  await disconnectApp(db, disconnecting.id, client.client_id);
  assert.deepEqual(await listConnectedApps(db, disconnecting.id), []);
  const disconnected = await postMcp({
    Authorization: `Bearer ${refreshed.access_token}`,
  });
  assert.equal(disconnected.status, 401);
  assert.match(
    disconnected.headers.get("WWW-Authenticate") ?? "",
    /invalid_token.*resource_metadata=/,
  );
  await assert.rejects(
    refreshAuthorization(info.authorizationServerUrl, {
      metadata,
      clientInformation: client,
      refreshToken: refreshed.refresh_token,
      resource: mcpUrl,
      fetchFn,
    }),
  );
  // Connecting again works, and other users of the same app are unaffected.
  await (await mcp((await connect(disconnecting)).access_token)).close();
  await ok(editor, "list_projects", {});

  // A deleted account's tokens stop working before they expire.
  const leaving = await account("Leaving");
  const leavingToken = (await connect(leaving)).access_token;
  await db.delete(user).where(eq(user.id, leaving.id));
  const gone = await postMcp({ Authorization: `Bearer ${leavingToken}` });
  assert.equal(gone.status, 401);

  for (const client of [
    editor,
    commenting,
    viewing,
    readOnly,
    stranger,
    orgViewing,
    orgEditing,
  ])
    await client.close();
  console.log("MCP server: OAuth, tools and permissions pass");
} finally {
  await mf.dispose();
  await db.delete(project).where(eq(project.ownerId, createdUsers[0] ?? ""));
  for (const id of createdOrganizations)
    await db.delete(organization).where(eq(organization.id, id));
  for (const id of createdUsers) await db.delete(user).where(eq(user.id, id));
  await db.$client.end();
  await rm(directory, { recursive: true, force: true });
}
