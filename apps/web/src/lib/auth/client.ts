import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { stripeClient } from "@better-auth/stripe/client";
import { createAuthClient } from "better-auth/client";
import {
  emailOTPClient,
  lastLoginMethodClient,
  organizationClient,
} from "better-auth/client/plugins";

export const authClient = createAuthClient({
  plugins: [
    emailOTPClient(),
    lastLoginMethodClient(),
    oauthProviderClient(),
    stripeClient({ subscription: true }),
    organizationClient({ teams: { enabled: true } }),
  ],
});
