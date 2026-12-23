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
  const write = await client.callTool({
    name: "create_project",
    arguments: {
      name: "Forbidden project",
      files: [{ path: "main.tex", content: "Hello." }],
    },
  });
  expect(write.isError).toBe(true);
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

test("external writes merge with live drafts, and conflicts wait for a choice", async ({
  page,
  baseURL,
}) => {
  const opened = page.waitForEvent("websocket", (socket) =>
    /\/api\/collaboration\/[^/]+\/[0-9a-f-]+$/i.test(
      new URL(socket.url()).pathname,
    ),
  );
  const editor = await createProject(page, "Drafts");
  const [projectId, nodeId] = new URL((await opened).url()).pathname
    .split("/")
    .slice(-2);
  const savedText = async () =>
    (await page.request.get(`/api/sources/${projectId}/${nodeId}`)).text();
  const original = await savedText();
  const { client } = await authorize(page, baseURL!, "Allow");
  const writeExternally = async (content: string) => {
    const result = await client.callTool({
      name: "write_files",
      arguments: { projectId, files: [{ path: "main.tex", content }] },
    });
    expect(result.isError, JSON.stringify(result.content)).toBeFalsy();
  };
  const peer = await page.context().newPage();
  await peer.goto(page.url());
  const peerEditor = peer.getByLabel("Source for main.tex");
  await expect(peerEditor).toBeVisible();

  const draft = article("Checkpoint the synchronized draft.");
  await editor.fill(draft);
  await expect(peerEditor).toContainText("Checkpoint the synchronized draft.");
  expect(await savedText()).toBe(original);
  await compile(page);
  expect(await savedText()).toBe(draft);

  await editor.fill(article("Live edit."));
  await expect(peerEditor).toContainText("Live edit.");
  await writeExternally(draft.replace("{article}", "[11pt]{article}"));
  await expect(peerEditor).toContainText(
    String.raw`\documentclass[11pt]{article}`,
  );
  await expect(peerEditor).toContainText("Live edit.");

  await editor.fill("Unsaved collaborator text.");
  await expect(peerEditor).toContainText("Unsaved collaborator text.");
  await writeExternally("External text.");
  const conflictOn = (tab: Page) =>
    tab.getByRole("alert").filter({ hasText: "The saved revision changed" });
  const conflict = conflictOn(page);
  await expect(conflict).toBeVisible();
  await expect(editor).toContainText("Unsaved collaborator text.");
  await page.getByRole("button", { name: "Compile", exact: true }).click();
  await expect(
    page.getByText(/conflicts with its saved revision/),
  ).toBeVisible();
  expect(await savedText()).toBe("External text.");
  await peer.reload();
  await expect(conflictOn(peer)).toBeVisible();
  await conflict.getByRole("button", { name: "Keep live draft" }).click();
  await expect(conflict).toBeHidden();
  await expect(conflictOn(peer)).toBeHidden();
  await expect.poll(savedText).toBe("Unsaved collaborator text.");

  await editor.fill("Abandoned collaborator text.");
  await expect(peerEditor).toContainText("Abandoned collaborator text.");
  await writeExternally("Replacement text.");
  await conflict.getByRole("button", { name: "Use saved revision" }).click();
  await expect(editor).toContainText("Replacement text.");
  await expect(peerEditor).toContainText("Replacement text.");
  expect(await savedText()).toBe("Replacement text.");
  await client.close();
});
