import { expect, test } from "bun:test";

import { consentRequest, grantedScopes } from "./consent";

test("a metadata-document client shows its host and where the code goes", () => {
  const request = consentRequest({
    clientId: "https://client.example.com/oauth/metadata.json",
    clientName: "  Example  ",
    redirectUri: "https://client.example.com/callback",
    scope: "projects:read projects:write offline_access",
  });

  expect(request).toMatchObject({
    clientName: "Example",
    metadataHost: "client.example.com",
    redirectTo: "client.example.com",
    read: true,
    write: true,
  });
});

test("a registered client has no metadata host, and an app scheme shows whole", () => {
  const request = consentRequest({
    clientId: "4f1c2b",
    clientName: null,
    redirectUri: "cursor://anysphere.cursor-mcp/oauth/callback",
    scope: "projects:read",
  });

  expect(request.metadataHost).toBeNull();
  expect(request.clientName).toBeNull();
  expect(request.redirectTo).toBe(
    "cursor://anysphere.cursor-mcp/oauth/callback",
  );
  expect(request.write).toBe(false);
});

test("unchecking changes keeps every other requested scope", () => {
  const request = consentRequest({
    clientId: "client",
    redirectUri: "http://127.0.0.1:1234/callback",
    scope: "openid projects:read projects:write offline_access",
  });

  expect(grantedScopes(request, false)).toEqual([
    "openid",
    "projects:read",
    "offline_access",
  ]);
  expect(grantedScopes(request, true)).toEqual(request.scopes);
});

test("without a scope, the client asked for both MCP scopes", () => {
  const request = consentRequest({
    clientId: "client",
    redirectUri: null,
    scope: null,
  });

  expect(request.scopes).toEqual(["projects:read", "projects:write"]);
  expect(request.redirectTo).toBeNull();
});
