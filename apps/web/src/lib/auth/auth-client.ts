import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { stripeClient } from "@better-auth/stripe/client";
import {
  emailOTPClient,
  lastLoginMethodClient,
  organizationClient,
} from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient({
  plugins: [
    lastLoginMethodClient(),
    emailOTPClient(),
    organizationClient({ teams: { enabled: true } }),
    stripeClient({ subscription: true }),
    // Carries an MCP client's signed OAuth request through sign-in and consent.
    oauthProviderClient(),
  ],
});
