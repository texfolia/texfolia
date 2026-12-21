import { ORIGIN } from "$app/env/private";
import { requireMcpAuth } from "@better-auth/mcp";
import { json } from "@sveltejs/kit";

import { executeMcpToolCall, MCP_TOOLS } from "#lib/server/mcp/tools.ts";

import type { RequestHandler } from "./$types";

const methodNotAllowed: RequestHandler = () =>
  new Response(null, { status: 405, headers: { Allow: "POST" } });

export const GET: RequestHandler = methodNotAllowed;
export const DELETE: RequestHandler = methodNotAllowed;

export const POST: RequestHandler = async ({
  request,
  locals,
  platform,
  url,
}) => {
  const payload = (await request.json().catch(() => null)) as {
    jsonrpc?: string;
    id?: string | number | null;
    method?: string;
    params?: { name?: string; arguments?: Record<string, unknown> };
  } | null;

  const id = payload?.id ?? null;

  if (payload?.method === "initialize") {
    return json({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2025-03-26",
        serverInfo: { name: "texfolia", version: "1.0.0" },
        capabilities: { tools: {} },
      },
    });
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
      platform,
      url,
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
      const scopes =
        typeof claims.scope === "string"
          ? claims.scope.split(/\s+/).filter(Boolean)
          : [];
      const canWriteScope =
        scopes.includes("mcp:write") ||
        scopes.includes("write") ||
        scopes.includes("projects:write");
      return executeMcpToolCall({
        id,
        toolName,
        args,
        userId,
        canWriteScope,
        locals,
        platform,
        url,
      });
    },
    { resource: `${ORIGIN}/mcp` },
  );

  return protectedHandler(request);
};
