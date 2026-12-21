import { ORIGIN } from "$app/env/private";
import { requireMcpAuth } from "@better-auth/mcp";
import { json } from "@sveltejs/kit";
import { and, eq, isNull, or } from "drizzle-orm";

import { oauthClient, oauthConsent } from "#lib/server/db/schema.ts";
import {
  executeMcpToolCall,
  MCP_TOOLS,
  mcpToolRequiresWrite,
} from "#lib/server/mcp/tools.ts";

import type { RequestHandler } from "./$types";

const methodNotAllowed: RequestHandler = () =>
  new Response(null, { status: 405, headers: { Allow: "POST" } });

export const GET: RequestHandler = methodNotAllowed;
export const DELETE: RequestHandler = methodNotAllowed;

export const POST: RequestHandler = async ({ request, locals }) => {
  const payload = (await request.json().catch(() => null)) as {
    jsonrpc?: string;
    id?: string | number | null;
    method?: string;
    params?: {
      protocolVersion?: string;
      name?: string;
      arguments?: Record<string, unknown>;
    };
  } | null;

  const id = payload?.id ?? null;

  if (payload?.method === "initialize") {
    return json({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion:
          payload.params?.protocolVersion === "2025-11-25"
            ? "2025-11-25"
            : "2025-03-26",
        serverInfo: { name: "texfolia", version: "1.0.0" },
        capabilities: { tools: {} },
      },
    });
  }

  if (
    payload?.method?.startsWith("notifications/") &&
    payload.id === undefined
  ) {
    return new Response(null, { status: 202 });
  }

  if (payload?.method === "tools/list") {
    return json({ jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } });
  }

  if (payload?.method !== "tools/call") {
    return json(
      {
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: "Method not found" },
      },
      { status: 400 },
    );
  }

  const toolName = payload.params?.name ?? "";
  const args = payload.params?.arguments ?? {};

  if (!request.headers.has("authorization") && locals.user) {
    return executeMcpToolCall({
      id,
      toolName,
      args,
      userId: locals.user.id,
      canWriteScope: true,
      locals,
    });
  }

  const protectedHandler = requireMcpAuth(
    locals.auth,
    async (_req, claims) => {
      const userId = typeof claims.sub === "string" ? claims.sub : "";
      if (!userId) {
        return json(
          {
            jsonrpc: "2.0",
            id,
            error: { code: -32001, message: "Unauthorized" },
          },
          { status: 401 },
        );
      }
      const clientId = typeof claims.azp === "string" ? claims.azp : "";
      const grants = await locals.db
        .select({ scopes: oauthConsent.scopes })
        .from(oauthConsent)
        .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
        .where(
          and(
            eq(oauthConsent.clientId, clientId),
            eq(oauthConsent.userId, userId),
            or(eq(oauthClient.disabled, false), isNull(oauthClient.disabled)),
          ),
        );
      if (!grants.length) {
        return json(
          {
            jsonrpc: "2.0",
            id,
            error: {
              code: -32001,
              message: "MCP authorization has been revoked.",
            },
          },
          {
            status: 401,
            headers: {
              "WWW-Authenticate": `Bearer error="invalid_token", resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/mcp"`,
            },
          },
        );
      }
      const grantedScopes = new Set(
        grants.flatMap((grant) => grant.scopes ?? []),
      );
      const scopes =
        typeof claims.scope === "string"
          ? claims.scope
              .split(/\s+/)
              .filter((scope) => grantedScopes.has(scope))
          : [];
      const canWriteScope = scopes.includes("mcp:write");
      if (!canWriteScope && !scopes.includes("mcp:read")) {
        return json(
          {
            jsonrpc: "2.0",
            id,
            error: { code: -32003, message: "MCP scope required." },
          },
          {
            status: 403,
            headers: {
              "WWW-Authenticate":
                'Bearer error="insufficient_scope", scope="mcp:read"',
            },
          },
        );
      }
      return executeMcpToolCall({
        id,
        toolName,
        args,
        userId,
        canWriteScope,
        locals,
      });
    },
    {
      resource: `${ORIGIN}/mcp`,
      challengeScopes: [
        mcpToolRequiresWrite(toolName) ? "mcp:write" : "mcp:read",
      ],
    },
  );

  return protectedHandler(request);
};
