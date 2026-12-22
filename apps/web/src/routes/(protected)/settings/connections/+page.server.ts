import { and, eq } from "drizzle-orm";

import {
  account,
  oauthAccessToken,
  oauthClient,
  oauthConsent,
  oauthRefreshToken,
} from "#lib/server/db/auth-schema.ts";

import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals }) => {
  const userId = locals.user!.id;
  const accounts = await locals.db
    .select({
      id: account.id,
      providerId: account.providerId,
      createdAt: account.createdAt,
    })
    .from(account)
    .where(eq(account.userId, userId));

  const mcpClients = await locals.db
    .select({
      id: oauthConsent.id,
      clientId: oauthConsent.clientId,
      scopes: oauthConsent.scopes,
      createdAt: oauthConsent.createdAt,
      name: oauthClient.name,
    })
    .from(oauthConsent)
    .leftJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
    .where(eq(oauthConsent.userId, userId));

  return {
    accounts: accounts.map((a) => ({
      id: a.id,
      providerId: a.providerId,
      createdAt: a.createdAt.toISOString(),
    })),
    mcpClients: mcpClients.map((c) => ({
      id: c.id,
      clientId: c.clientId,
      name: c.name ?? c.clientId,
      scopes: Array.isArray(c.scopes)
        ? c.scopes.join(" ")
        : String(c.scopes ?? ""),
      createdAt: c.createdAt ? c.createdAt.toISOString() : "",
    })),
  };
};

export const actions: Actions = {
  revokeClient: async ({ request, locals }) => {
    const fd = await request.formData();
    const clientId = String(fd.get("clientId") ?? "");
    const userId = locals.user!.id;
    if (!clientId) return { ok: false };
    await locals.db.transaction(async (tx) => {
      await tx
        .delete(oauthAccessToken)
        .where(
          and(
            eq(oauthAccessToken.clientId, clientId),
            eq(oauthAccessToken.userId, userId),
          ),
        );
      await tx
        .delete(oauthConsent)
        .where(
          and(
            eq(oauthConsent.clientId, clientId),
            eq(oauthConsent.userId, userId),
          ),
        );
      await tx
        .delete(oauthRefreshToken)
        .where(
          and(
            eq(oauthRefreshToken.clientId, clientId),
            eq(oauthRefreshToken.userId, userId),
          ),
        );
    });
    return { ok: true };
  },
};
