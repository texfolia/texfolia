import { queryOptions } from "@tanstack/react-query";
import { createServerFn } from "@tanstack/react-start";
import { and, eq } from "drizzle-orm";
import * as v from "valibot";

import {
  account,
  oauthAccessToken,
  oauthClient,
  oauthConsent,
  oauthRefreshToken,
} from "#lib/server/db/auth-schema.ts";
import { requireUser } from "#lib/server/projects/request.ts";

const loadConnections = createServerFn().handler(async ({ context }) => {
  const { db } = context;
  const { id: userId } = requireUser(context);
  const [accounts, clients] = await Promise.all([
    db
      .select({
        id: account.id,
        providerId: account.providerId,
        createdAt: account.createdAt,
      })
      .from(account)
      .where(eq(account.userId, userId)),
    db
      .select({
        id: oauthConsent.id,
        clientId: oauthConsent.clientId,
        scopes: oauthConsent.scopes,
        name: oauthClient.name,
      })
      .from(oauthConsent)
      .leftJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
      .where(eq(oauthConsent.userId, userId)),
  ]);
  return {
    accounts: accounts.map(({ createdAt, ...account }) => ({
      ...account,
      createdAt: createdAt.toISOString(),
    })),
    clients: clients.map(({ name, scopes, ...client }) => ({
      ...client,
      name: name ?? client.clientId,
      scopes: scopes.join(" "),
    })),
  };
});

export const connectionsQuery = queryOptions({
  queryKey: ["connections"],
  queryFn: ({ signal }) => loadConnections({ signal }),
});

/** Ends an app's access, along with the tokens it holds. */
export const revokeClient = createServerFn({ method: "POST" })
  .validator(v.string())
  .handler(({ context, data: clientId }) => {
    const { id: userId } = requireUser(context);
    return context.db.transaction(async (tx) => {
      for (const table of [oauthAccessToken, oauthConsent, oauthRefreshToken])
        await tx
          .delete(table)
          .where(and(eq(table.clientId, clientId), eq(table.userId, userId)));
    });
  });
