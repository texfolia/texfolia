import { createHash, randomBytes, randomUUID } from "node:crypto";

import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import type { Page } from "@playwright/test";

import { article, compile, createProject, expect, test } from "./support.ts";

test.beforeEach(({ account: _account }) => {});

/** Registers a client as a remote MCP app would and approves it in a browser. */
async function authorize(page: Page, baseURL: string, consent: string) {
  const resource = new URL("/mcp", baseURL).href;
  const discover = async (path: string) => {
    const response = await fetch(new URL(path, baseURL));
    expect(response.ok).toBe(true);
    return (await response.json()) as {
      registration_endpoint: string;
      authorization_endpoint: string;
      token_endpoint: string;
      revocation_endpoint: string;
    };
  };
  const metadata = await discover("/.well-known/oauth-protected-resource/mcp");
  expect(metadata).toMatchObject({
    resource,
    authorization_servers: [new URL("/api/auth", baseURL).href],
  });
  const endpoints = await discover(
    "/.well-known/oauth-authorization-server/api/auth",
  );

  const callback = "http://127.0.0.1:3000/mcp-client-callback";
  const scope = "openid offline_access mcp:read mcp:write";
  const registered = await fetch(endpoints.registration_endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: "Texfolia browser test",
      application_type: "native",
      redirect_uris: [callback],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      scope,
    }),
  });
  expect(registered.status).toBe(201);
  const { client_id } = (await registered.json()) as { client_id: string };

  const verifier = randomBytes(32).toString("base64url");
  const state = randomUUID();
  const authorization = new URL(endpoints.authorization_endpoint);
  authorization.search = new URLSearchParams({
    client_id,
    response_type: "code",
    redirect_uri: callback,
    resource,
    scope,
    state,
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  }).toString();
  const consentPage = await page.context().newPage();
  await consentPage.route(`${callback}?*`, (route) =>
    route.fulfill({ body: "OAuth callback received" }),
  );
  await consentPage.goto(authorization.href, { waitUntil: "networkidle" });
  await consentPage.getByRole("button", { name: consent, exact: true }).click();
  await consentPage.waitForURL(
    (url) => url.pathname === "/mcp-client-callback",
  );
  const parameters = new URL(consentPage.url()).searchParams;
  await consentPage.close();
  expect(parameters.get("state")).toBe(state);

  // Like any client outside a browser, these requests have no Origin.
  const postForm = (url: string, fields: Record<string, string>) =>
    fetch(url, {
      method: "POST",
      body: new URLSearchParams({ ...fields, client_id }),
    });
  const exchanged = await postForm(endpoints.token_endpoint, {
    grant_type: "authorization_code",
    code: parameters.get("code") ?? "",
    code_verifier: verifier,
    redirect_uri: callback,
    resource,
  });
  expect(exchanged.status).toBe(200);
  const tokens = (await exchanged.json()) as {
    access_token: string;
    refresh_token: string;
    scope: string;
  };

  const client = new Client({
    name: "texfolia-browser-test",
    version: "1.0.0",
  });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(resource), {
      authProvider: { token: async () => tokens.access_token },
    }),
  );
  return { client, endpoints, postForm, resource, tokens };
}

test("a read-only MCP client can read, refresh and be revoked, but not write", async ({
  page,
  baseURL,
}) => {
  const { client, endpoints, postForm, resource, tokens } = await authorize(
    page,
    baseURL!,
    "Allow read only",
  );
  const scopes = tokens.scope.split(" ");
  expect(scopes).toContain("mcp:read");
  expect(scopes).not.toContain("mcp:write");
  const read = await client.callTool({ name: "list_projects", arguments: {} });
  expect(read.isError).toBeFalsy();
  const offered = (await client.listTools()).tools.map(({ name }) => name);
  expect(offered).toContain("read_file");
  for (const name of ["create_project", "edit_file", "delete_file", "git_sync"])
    expect(offered).not.toContain(name);
  await expect(
    client.callTool({
      name: "create_project",
      arguments: { name: "Forbidden project" },
    }),
  ).rejects.toThrow();
  await client.close();

  const refresh = (refresh_token: string) =>
    postForm(endpoints.token_endpoint, {
      grant_type: "refresh_token",
      refresh_token,
      resource,
    });
  const refreshed = await refresh(tokens.refresh_token);
  expect(refreshed.status).toBe(200);
  const { refresh_token } = (await refreshed.json()) as typeof tokens;
  const revoked = await postForm(endpoints.revocation_endpoint, {
    token: refresh_token,
    token_type_hint: "refresh_token",
  });
  expect(revoked.ok).toBe(true);
  const denied = await refresh(refresh_token);
  expect(denied.status).toBe(400);
  expect(await denied.json()).toMatchObject({ error: "invalid_grant" });
});

test("OAuth forms need no origin, except from a signed-in browser", async ({
  page,
  baseURL,
}) => {
  const cookies = await page.context().cookies();
  const Cookie = cookies.map(({ name, value }) => `${name}=${value}`).join(";");
  const send = (path: string, headers: Record<string, string> = {}) =>
    fetch(new URL(path, baseURL), {
      method: "POST",
      headers,
      body: new URLSearchParams({ token: "unknown", client_id: "unknown" }),
    }).then(({ status }) => status);
  for (const endpoint of ["token", "revoke", "introspect"]) {
    const path = `/api/auth/oauth2/${endpoint}`;
    expect(await send(path)).not.toBe(403);
    expect(await send(path, { Cookie })).toBe(403);
    expect(await send(path, { Cookie, Origin: "null" })).toBe(403);
    expect(await send(path, { Cookie, Origin: "https://evil.example" })).toBe(
      403,
    );
  }
  expect(await send("/projects", { Cookie })).toBe(403);
  const consent = await fetch(new URL("/api/auth/oauth2/consent", baseURL), {
    method: "POST",
    headers: {
      Cookie,
      Origin: "https://evil.example",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ accept: true }),
  });
  expect(consent.status).toBe(403);

  // A signed-in person's browser cannot be made to submit a form either.
  await page.route("https://evil.example/", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<form method="post" action="${baseURL}/settings/profile"><button>Go</button></form>`,
    }),
  );
  await page.goto("https://evil.example/");
  const [response] = await Promise.all([
    page.waitForResponse((item) => item.request().method() === "POST"),
    page.getByRole("button", { name: "Go" }).click(),
  ]);
  expect(response.status()).toBe(403);
});

test("an MCP client and people edit the same live document", async ({
  page,
  baseURL,
}) => {
  const editor = await createProject(
    page,
    "Live",
    article("First sentence.\n\nSecond sentence."),
  );
  const projectId = new URL(page.url()).pathname.split("/").at(-1)!;
  const { client } = await authorize(page, baseURL!, "Allow");
  const call = async (name: string, input: object) => {
    const { content, isError } = await client.callTool({
      name,
      arguments: { projectId, ...input },
    });
    const [first] = content as { type: string; text?: string }[];
    return { isError: Boolean(isError), text: first?.text ?? "" };
  };
  const read = async () => {
    const { text } = await call("read_file", { path: "main.tex" });
    return JSON.parse(text) as { content: string; revision: string };
  };

  // Nothing has compiled or saved this text, and the client still sees it.
  await expect.poll(async () => (await read()).content).toContain("Second");
  const before = await read();
  await editor.locator(".cm-line").nth(2).click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Typed by a person.");
  await expect
    .poll(async () => (await read()).content)
    .toContain("Typed by a person.");

  const edited = await call("edit_file", {
    path: "main.tex",
    edits: [{ oldText: "Second sentence.", newText: "Written by a client." }],
  });
  expect(edited.isError, edited.text).toBe(false);
  await expect(editor).toContainText("Written by a client.");
  await expect(editor).toContainText("First sentence. Typed by a person.");

  // Changes based on text that is gone are refused, not merged or dropped.
  for (const stale of [
    await call("edit_file", {
      path: "main.tex",
      edits: [{ oldText: "Second sentence.", newText: "Lost" }],
    }),
    await call("replace_file", {
      path: "main.tex",
      content: "Lost",
      revision: before.revision,
    }),
  ])
    expect(stale.isError).toBe(true);
  await expect(editor).not.toContainText("Lost");

  const replaced = await call("replace_file", {
    path: "main.tex",
    content: article("Replaced."),
    revision: (await read()).revision,
  });
  expect(replaced.isError, replaced.text).toBe(false);
  await expect(editor).toContainText("Replaced.");
  await compile(page);
  await client.close();
});
