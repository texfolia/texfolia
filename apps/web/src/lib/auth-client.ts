import { passkeyClient } from "@better-auth/passkey/client";
import { stripeClient } from "@better-auth/stripe/client";
import {
  lastLoginMethodClient,
  organizationClient,
  twoFactorClient,
} from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient({
  plugins: [
    lastLoginMethodClient(),
    organizationClient({ teams: { enabled: true } }),
    stripeClient({ subscription: true }),
    twoFactorClient(),
    passkeyClient(),
  ],
});
