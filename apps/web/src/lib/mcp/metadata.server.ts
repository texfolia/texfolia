import {
  oauthProviderAuthServerMetadata,
  oauthProviderOpenIdConfigMetadata,
} from "@better-auth/oauth-provider";

import type { Auth } from "#/features/auth/auth";

// Public metadata: browser-based MCP clients read it cross-origin, without
// credentials.
const cors = { "Access-Control-Allow-Origin": "*" };

/**
 * OAuth discovery documents at the origin's root. Clients look for the
 * authorization server's metadata at `/.well-known/<kind>` followed by the
 * issuer's path (/api/auth), and for the MCP endpoint's at
 * `/.well-known/oauth-protected-resource/mcp`.
 */
export async function serveOAuthMetadata(request: Request, auth: Auth) {
  const { pathname } = new URL(request.url);
  const kind = pathname.split("/")[2];
  if (kind === "oauth-protected-resource") {
    // The MCP plugin answers this path itself.
    const response = await auth.handler(request);
    const headers = new Headers(response.headers);
    headers.set("Access-Control-Allow-Origin", "*");
    return new Response(response.body, { status: response.status, headers });
  }
  if (kind === "oauth-authorization-server")
    return oauthProviderAuthServerMetadata(auth, { headers: cors })(request);
  if (kind === "openid-configuration")
    return oauthProviderOpenIdConfigMetadata(auth, { headers: cors })(request);
  return new Response("Not found", { status: 404 });
}
