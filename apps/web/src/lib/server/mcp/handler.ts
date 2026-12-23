import { requireMcpAuth } from "@better-auth/mcp";
import { createMCPServer } from "@tanstack/ai-mcp/server";
import { env } from "cloudflare:workers";
import { and, eq, isNull, or } from "drizzle-orm";

import { oauthClient, oauthConsent } from "#lib/server/db/schema.ts";
import { remoteProjectTools } from "#lib/server/mcp/tools.ts";
import type { Services } from "#lib/server/services.ts";

/** Serves the project tools to an MCP client that a person has authorized. */
export function handleMcpRequest(services: Services, request: Request) {
  const resource = `${env.ORIGIN}/mcp`;
  const metadata = `${env.ORIGIN}/.well-known/oauth-protected-resource/mcp`;
  return requireMcpAuth(
    services.auth,
    async (verifiedRequest, claims) => {
      const userId = typeof claims.sub === "string" ? claims.sub : "";
      const clientId = typeof claims.azp === "string" ? claims.azp : "";
      const [grant] = await services.db
        .select({ scopes: oauthConsent.scopes })
        .from(oauthConsent)
        .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
        .where(
          and(
            eq(oauthConsent.clientId, clientId),
            eq(oauthConsent.userId, userId),
            or(eq(oauthClient.disabled, false), isNull(oauthClient.disabled)),
          ),
        )
        .limit(1);
      if (!userId || !clientId || !grant) {
        return new Response("MCP authorization has been revoked.", {
          status: 401,
          headers: {
            "WWW-Authenticate": `Bearer error="invalid_token", resource_metadata="${metadata}"`,
          },
        });
      }
      const scopes =
        typeof claims.scope === "string"
          ? claims.scope
              .split(/\s+/)
              .filter((scope) => grant.scopes.includes(scope))
          : [];
      const canWrite = scopes.includes("mcp:write");
      if (!canWrite && !scopes.includes("mcp:read")) {
        return new Response("MCP scope required.", {
          status: 403,
          headers: {
            "WWW-Authenticate": `Bearer error="insufficient_scope", scope="mcp:read", resource_metadata="${metadata}"`,
          },
        });
      }
      const rate = await env.MCP_REQUESTS.limit({ key: userId });
      if (!rate.success)
        return new Response("MCP request rate limit exceeded.", {
          status: 429,
        });
      const server = createMCPServer({
        name: "texfolia",
        version: "1.0.0",
        sessions: "stateless",
        tools: await remoteProjectTools(services, userId, canWrite),
      });
      return server.handle(verifiedRequest, {
        authInfo: {
          token:
            verifiedRequest.headers.get("authorization")?.split(/\s+/, 2)[1] ??
            "",
          clientId,
          scopes,
          extra: { sub: userId },
        },
      });
    },
    { resource, challengeScopes: ["mcp:read"] },
  )(request);
}
