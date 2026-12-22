import { STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET } from "$app/env/private";

import { createStripeClient } from "#lib/server/billing/stripe.ts";

export const stripeClient = createStripeClient(
  STRIPE_SECRET_KEY,
  STRIPE_WEBHOOK_SECRET,
);
