import { env } from "cloudflare:workers";

import { createStripeClient } from "#lib/server/billing/stripe.ts";

let client: ReturnType<typeof createStripeClient>;

/** There is no client, and no billing, without Stripe keys. */
export function getStripeClient() {
  return (client ??= createStripeClient(
    env.STRIPE_SECRET_KEY,
    env.STRIPE_WEBHOOK_SECRET,
  ));
}
