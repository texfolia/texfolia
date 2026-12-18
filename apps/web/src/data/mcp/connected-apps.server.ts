import { and, desc, eq } from "drizzle-orm";

import type { Db } from "~/db";
import {
  user as userTable,
  oauthAccessToken,
  oauthClient,
  oauthConsent,
  oauthRefreshToken,
} from "~/db/schema";
import { writeScope } from "~/lib/mcp/oauth";

/** The MCP clients a user has approved, most recently approved first. */
export async function listConnectedApps(db: Db, userId: string) {
  const rows = await db
    .select({
      clientId: oauthConsent.clientId,
      name: oauthClient.name,
      scopes: oauthConsent.scopes,
      connectedAt: oauthConsent.createdAt,
      updatedAt: oauthConsent.updatedAt,
    })
    .from(oauthConsent)
    .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
    .where(eq(oauthConsent.userId, userId))
    .orderBy(desc(oauthConsent.updatedAt));
  return rows.map(({ scopes, name, clientId, ...row }) => ({
    ...row,
    clientId,
    name: name?.trim().slice(0, 100) || null,
    // A metadata-document client's ID is its own URL, naming who publishes it.
    publisher:
      clientId.startsWith("https://") && URL.canParse(clientId)
        ? new URL(clientId).host
        : null,
    canWrite: scopes.includes(writeScope),
  }));
}

export type ConnectedApp = Awaited<
  ReturnType<typeof listConnectedApps>
>[number];

/**
 * Disconnects an MCP client: its approval and every token it holds for this
 * user. Access tokens are JWTs nothing can recall, so the MCP endpoint also
 * refuses any whose approval is gone (`isConnected`).
 */
export async function disconnectApp(db: Db, userId: string, clientId: string) {
  await db.transaction(async (tx) => {
    await tx
      .delete(oauthAccessToken)
      .where(
        and(
          eq(oauthAccessToken.userId, userId),
          eq(oauthAccessToken.clientId, clientId),
        ),
      );
    await tx
      .delete(oauthRefreshToken)
      .where(
        and(
          eq(oauthRefreshToken.userId, userId),
          eq(oauthRefreshToken.clientId, clientId),
        ),
      );
    await tx
      .delete(oauthConsent)
      .where(
        and(
          eq(oauthConsent.userId, userId),
          eq(oauthConsent.clientId, clientId),
        ),
      );
  });
}

/** Whether the user still approves this client. */
export async function isConnected(db: Db, userId: string, clientId: string) {
  const [row] = await db
    .select({ id: oauthConsent.id })
    .from(oauthConsent)
    .where(
      and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, clientId)),
    )
    .limit(1);
  return Boolean(row);
}

export async function readMcpUser(db: Db, userId: string) {
  const [user] = await db
    .select({ id: userTable.id, name: userTable.name })
    .from(userTable)
    .where(eq(userTable.id, userId));
  return user;
}
