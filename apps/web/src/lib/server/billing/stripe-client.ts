import { env } from "cloudflare:workers";

import { createStripeClient } from "#lib/server/billing/stripe.ts";

let client: ReturnType<typeof createStripeClient>;

/** Created on first use, because SvelteKit's build loads this without an env. */
export function getStripeClient() {
  return (client ??= createStripeClient(
    env.STRIPE_SECRET_KEY,
    env.STRIPE_WEBHOOK_SECRET,
  ));
}
