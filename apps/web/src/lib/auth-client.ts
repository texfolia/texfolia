import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { emailOTPClient, organizationClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

import { RequestError } from "#lib/request-error.ts";

export const authClient = createAuthClient({
  plugins: [
    emailOTPClient(),
    organizationClient({ teams: { enabled: true } }),
    oauthProviderClient(),
  ],
});

/** The data of an auth request, or its refusal as an error. */
export async function authData<T>(
  request: Promise<{
    data: T;
    error: { status: number; message?: string } | null;
  }>,
) {
  const { data, error } = await request;
  if (error)
    throw new RequestError(
      error.status,
      error.message ?? "The request failed. Try again.",
    );
  return data;
}
