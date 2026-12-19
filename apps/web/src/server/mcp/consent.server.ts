import type { Auth } from "~/lib/auth/auth";

import { consentRequest } from "../../lib/mcp/consent";

export async function readConsentRequest(
  auth: Auth,
  headers: Headers,
  rawQuery: string,
) {
  const { verifyOAuthQueryParams } =
    await import("@better-auth/oauth-provider");
  const params = new URLSearchParams(rawQuery);
  const signedNames = new Set([
    "sig",
    "ba_param",
    ...params.getAll("ba_param"),
  ]);
  const query = new URLSearchParams(
    [...params].filter(([name]) => signedNames.has(name)),
  );
  const { secret } = await auth.$context;
  if (!(await verifyOAuthQueryParams(query.toString(), secret)))
    throw new Error(
      "This request expired. Start connecting again from your MCP client.",
    );
  const session = await auth.api.getSession({ headers });
  // Signing in again continues the same request.
  if (!session) return { signedIn: false as const };
  const clientId = query.get("client_id") ?? "";
  const client = await auth.api.getOAuthClientPublic({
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
}
