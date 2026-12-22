import { emailOTPClient, organizationClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/svelte";

export const authClient = createAuthClient({
  plugins: [emailOTPClient(), organizationClient({ teams: { enabled: true } })],
});
