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
  requireTestDb,
  signSessionCookieHeader,
} from "./harness";

// A client discovers, registers, signs in, consents and calls tools the way an
// MCP client does, against the app's real auth, access checks, Postgres, R2 and
// collaboration rooms. Only the build coordinator is a fixture.
const { connectionString, db } = requireTestDb();
const directory = await mkdtemp(join(tmpdir(), "texfolia-mcp-"));
const secret = "mcp-integration-secret-not-for-production";
const base = "http://localhost";
const mcpUrl = new URL("/mcp", base);
const redirectUri = "http://127.0.0.1:43210/callback";
const pdf = new TextEncoder().encode("%PDF-1.7\nfixture\n%%EOF\n");
const compiled = new Set<string>();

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
      if (path.endsWith("/changed")) return new Response(null, { status: 204 });
      if (path.endsWith("/compile")) {
        const id = request.headers.get("X-Compilation-Id");
        assert(id);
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
              diagnostics: [],
              objectKey: `artifacts/${id}.pdf`,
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
  for (const name of [
    "list_projects",
    "read_file",
    "edit_file",
    "compile",
    "get_pdf",
    "add_comment",
  ])
    assert(tools.has(name), `missing ${name}`);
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
  await ok(editor, "edit_file", {
    projectId,
    path: "chapters/intro.tex",
    version: read.version,
    edits: [{ oldText: "every comment", newText: "each comment" }],
  });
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
  const pdfResult = await editor.callTool({
    name: "get_pdf",
    arguments: { projectId },
  });
  assert(!pdfResult.isError, text(pdfResult));
  const resource = pdfResult.content[1];
  assert(resource?.type === "resource" && "blob" in resource.resource);
  assert.equal(resource.resource.mimeType, "application/pdf");
  assert.deepEqual(
    new Uint8Array(Buffer.from(resource.resource.blob, "base64")),
    pdf,
  );

  // The commenter can comment but not edit.
  const commenting = await mcp((await connect(commenter)).access_token);
  const thread = await ok(commenting, "add_comment", {
    projectId,
    path: "chapters/intro.tex",
    quote: "Quote me here.",
    body: "Is this anchored?",
  });
  await ok(commenting, "add_comment", {
    projectId,
    threadId: thread.threadId,
    body: "A reply.",
  });
  await denied(
    commenting,
    "add_comment",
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
    "add_comment",
    { projectId, threadId: thread.threadId, body: "No" },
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
    "add_comment",
  ])
    assert(!readOnlyTools.has(name), `${name} offered without write`);
  assert(readOnlyTools.has("read_file"));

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
