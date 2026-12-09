import { requireMcpAuth } from "@better-auth/mcp";
import { createDb, type Db } from "@texfolia/db";
import { user as userTable } from "@texfolia/db/schema";
import { eq } from "drizzle-orm";

import type { Auth } from "#/lib/auth/auth";
import { createEmailDelivery } from "#/lib/email/delivery";

import { isConnected } from "./connected-apps.server";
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
      try {
        await reader.cancel(reason);
      } finally {
        await finish();
      }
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

/** A 401 that sends the client back through sign-in (RFC 6750, RFC 9728). */
function invalidToken(baseURL: string, message: string) {
  const metadata = new URL("/.well-known/oauth-protected-resource/mcp", baseURL)
    .href;
  return rpcError(401, message, {
    "WWW-Authenticate": `Bearer error="invalid_token", error_description="${message}", resource_metadata="${metadata}"`,
  });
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
  secret,
}: {
  request: Request;
  db: Db;
  auth: Auth;
  env: McpHandlerEnv;
  baseURL: string;
  /** Signs PDF links: BETTER_AUTH_SECRET. */
  secret: string;
}) {
  return requireMcpAuth(
    auth,
    async (verified, claims) => {
      const userId = typeof claims.sub === "string" ? claims.sub : null;
      if (!userId) return invalidToken(baseURL, "The token names no user.");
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
      if (!user) return invalidToken(baseURL, "This account no longer exists.");
      // Disconnecting in Settings ends access now, not when the token expires.
      const clientId = typeof claims.azp === "string" ? claims.azp : null;
      if (!clientId || !(await isConnected(db, userId, clientId)))
        return invalidToken(
          baseURL,
          "This app was disconnected. Connect it again.",
        );
      const scopes =
        typeof claims.scope === "string" ? claims.scope.split(" ") : [];
      // A tool can still be running while the response streams, after the
      // request's own connection has closed.
      const toolDb = createDb(env.HYPERDRIVE.connectionString);
      const close = () => toolDb.$client.end();
      try {
        const server = createMcpServer({
          db: toolDb,
          env,
          user,
          clientId,
          scopes: new Set(scopes),
          links: { baseURL, secret },
          email: createEmailDelivery(env.BACKGROUND, baseURL),
          signal: verified.signal,
        });
        const response = await server.handle(verified, {
          authInfo: {
            token: "",
            clientId,
            scopes,
            expiresAt: claims.exp,
            extra: { sub: userId },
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
