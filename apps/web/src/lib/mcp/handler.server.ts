import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { createDb, type Db } from "@texfolia/db";
import { user as userTable } from "@texfolia/db/schema";
import { eq } from "drizzle-orm";

import { type Auth, createAuth } from "#/lib/auth";
import { createEmailDelivery } from "#/lib/email/delivery";
import { lazy } from "#/lib/lazy";

import { mcpResource, mcpScopes, readScope } from "./oauth";
import { createMcpServer, type McpEnv } from "./server";

export type McpHandlerEnv = McpEnv &
  Pick<Env, "BACKGROUND" | "MCP_REQUESTS" | "HYPERDRIVE">;

/** Runs `done` once the body has been read or cancelled. */
function whenSent(response: Response, done: () => Promise<void>) {
  let finished: Promise<void> | undefined;
  const finish = () => (finished ??= done());
  if (!response.body) {
    void finish();
    return response;
  }
  const reader = response.body.getReader();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done: end, value } = await reader.read();
        if (end) {
          controller.close();
          await finish();
        } else controller.enqueue(value);
      } catch (error) {
        controller.error(error);
        await finish();
      }
    },
    async cancel(reason) {
      await reader.cancel(reason);
      await finish();
    },
  });
  return new Response(body, response);
}

function rpcError(status: number, message: string, headers?: HeadersInit) {
  return Response.json(
    { jsonrpc: "2.0", error: { code: -32000, message }, id: null },
    { status, headers: { "Cache-Control": "no-store", ...headers } },
  );
}

/**
 * Serves one MCP request (Streamable HTTP) for the account an OAuth access
 * token belongs to. A missing, expired or foreign token gets a 401 whose
 * WWW-Authenticate header points clients at the OAuth metadata.
 */
export function handleMcpRequest({
  request,
  db,
  auth,
  env,
  baseURL,
}: {
  request: Request;
  db: Db;
  auth: Auth;
  env: McpHandlerEnv;
  baseURL: string;
}) {
  return requireMcpAuth(
    auth,
    async (verified, claims) => {
      const userId = typeof claims.sub === "string" ? claims.sub : null;
      if (!userId) return rpcError(401, "The token names no user.");
      const { success } = await env.MCP_REQUESTS.limit({ key: userId });
      if (!success)
        return rpcError(429, "Too many requests. Wait a minute.", {
          "Retry-After": "60",
        });
      // A deleted account's tokens stop working at once, not when they expire.
      const [user] = await db
        .select({ id: userTable.id, name: userTable.name })
        .from(userTable)
        .where(eq(userTable.id, userId));
      if (!user) return rpcError(401, "This account no longer exists.");
      const scopes =
        typeof claims.scope === "string" ? claims.scope.split(" ") : [];
      // A tool can still be running while the response streams, after the
      // request's own connection has closed.
      const toolDb = createDb(env.HYPERDRIVE.connectionString);
      const handler = createMcpHandler(
        () =>
          createMcpServer({
            db: toolDb,
            auth: lazy(() => createAuth(toolDb)),
            env,
            user,
            scopes: new Set(scopes),
            email: createEmailDelivery(env.BACKGROUND, baseURL),
            signal: verified.signal,
          }),
        // Clients still on the 2025 protocol revisions are served too.
        { legacy: "stateless" },
      );
      const close = () => toolDb.$client.end();
      try {
        const response = await handler.fetch(verified, {
          authInfo: {
            token: "",
            clientId: typeof claims.azp === "string" ? claims.azp : "",
            scopes,
            expiresAt: claims.exp,
          },
        });
        return whenSent(response, close);
      } catch (error) {
        await close();
        throw error;
      }
    },
    {
      resource: mcpResource(baseURL),
      requiredScopes: [readScope],
      challengeScopes: [...mcpScopes, "offline_access"],
    },
  )(request);
}
