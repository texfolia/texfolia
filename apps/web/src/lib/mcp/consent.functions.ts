import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import * as v from "valibot";

import { consentRequest } from "./consent";

/**
 * What an MCP client asked for, read from the signed authorization request in
 * the consent page's query. The signature proves the query is the one the
 * authorization endpoint made, not that its client is who it says.
 */
export const getConsentRequest = createServerFn({ method: "GET" })
  .validator(v.object({ query: v.pipe(v.string(), v.maxLength(16_384)) }))
  .handler(async ({ data, context }) => {
    const { verifyOAuthQueryParams } =
      await import("@better-auth/oauth-provider");
    const params = new URLSearchParams(data.query);
    const signedNames = new Set([
      "sig",
      "ba_param",
      ...params.getAll("ba_param"),
    ]);
    const query = new URLSearchParams(
      [...params].filter(([name]) => signedNames.has(name)),
    );
    const { secret } = await context.auth.$context;
    if (!(await verifyOAuthQueryParams(query.toString(), secret)))
      throw new Error(
        "This request expired. Start connecting again from your MCP client.",
      );
    const headers = getRequestHeaders();
    const session = await context.auth.api.getSession({ headers });
    // Signing in again continues the same request.
    if (!session) return { signedIn: false as const };
    const clientId = query.get("client_id") ?? "";
    const client = await context.auth.api.getOAuthClientPublic({
      query: { client_id: clientId },
      headers,
    });
    return {
      signedIn: true as const,
      email: session.user.email,
      ...consentRequest({
        clientId,
        clientName: client.client_name,
        redirectUri: query.get("redirect_uri"),
        scope: query.get("scope"),
      }),
    };
  });
