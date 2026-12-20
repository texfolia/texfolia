import { STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET } from "$app/env/private";
import { error, json } from "@sveltejs/kit";
import Stripe from "stripe";

import { handleStripeEvent } from "#lib/server/billing.ts";

import type { RequestHandler } from "./$types";

export const POST: RequestHandler = async ({ request, locals }) => {
  if (!STRIPE_WEBHOOK_SECRET) {
    throw error(400, "STRIPE_WEBHOOK_SECRET is not configured");
  }
  const sig = request.headers.get("stripe-signature");
  if (!sig) throw error(400, "Missing stripe-signature header");

  const rawBody = await request.text();
  const stripe = new Stripe(STRIPE_SECRET_KEY || "sk_test_webhook");

  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(
      rawBody,
      sig,
      STRIPE_WEBHOOK_SECRET,
    );
  } catch {
    throw error(400, "Invalid Stripe webhook signature");
  }

  await handleStripeEvent(locals.db, event);
  return json({ received: true, type: event.type });
};
