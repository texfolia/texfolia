import Stripe from "stripe";

import { paidPlans } from "#/features/billing/plans";
import {
  aiMeterSettings,
  defaultAiMeterEventName,
  isStripeAutomaticTaxEnabled,
  isValidAiMeter,
  stripeTaxCodes,
  validateAiPrice,
  validatePlanPrice,
} from "#/features/billing/stripe";

const key = process.env.STRIPE_SECRET_KEY;
if (!key) throw new Error("Set STRIPE_SECRET_KEY before configuring billing");
const stripe = new Stripe(key, { apiVersion: "2026-10-28.endive" });
const automaticTax = isStripeAutomaticTaxEnabled();

for (const [plan, config] of Object.entries(paidPlans) as [
  keyof typeof paidPlans,
  (typeof paidPlans)[keyof typeof paidPlans],
][]) {
  const lookup = `texfolia_${plan}_monthly`;
  let price = (
    await stripe.prices.list({
      lookup_keys: [lookup],
      limit: 1,
      expand: ["data.product"],
    })
  ).data[0];
  if (!price) {
    const product = await stripe.products.create(
      {
        name: `Texfolia ${config.name}`,
        tax_code: stripeTaxCodes[plan],
        metadata: { plan },
      },
      { idempotencyKey: `${lookup}_product` },
    );
    price = await stripe.prices.create(
      {
        product: product.id,
        lookup_key: lookup,
        currency: "usd",
        unit_amount: config.monthlyUsd * 100,
        tax_behavior: "exclusive",
        recurring: { interval: "month", usage_type: "licensed" },
        expand: ["product"],
      },
      { idempotencyKey: `${lookup}_price` },
    );
  }
  validatePlanPrice(plan, price, { automaticTax });
  console.info(`STRIPE_${plan.toUpperCase()}_PRICE_ID=${price.id}`);
}

// The AI usage meter sums nano-dollars by Stripe customer ID. Meter event names
// are unique per account, so an existing meter is reused, never duplicated.
const meterEventName =
  process.env.STRIPE_AI_METER_EVENT_NAME || defaultAiMeterEventName;
let meter: Stripe.Billing.Meter | undefined;
for await (const existing of stripe.billing.meters.list({ limit: 100 }))
  if (existing.event_name === meterEventName) {
    meter = existing;
    break;
  }
if (!meter) {
  meter = await stripe.billing.meters.create(
    {
      display_name: "Texfolia AI usage (nano-dollars)",
      event_name: meterEventName,
      ...aiMeterSettings,
    },
    { idempotencyKey: `${meterEventName}_meter` },
  );
}
if (meter.status !== "active")
  throw new Error(
    `The ${meterEventName} meter (${meter.id}) is inactive. Reactivate it in Stripe, then run this again.`,
  );
if (!isValidAiMeter(meter, meterEventName))
  throw new Error(
    `The ${meterEventName} meter (${meter.id}) must sum the "value" payload by "stripe_customer_id" (by ID) with no aggregation window. Meters cannot be edited: deactivate it, or set STRIPE_AI_METER_EVENT_NAME to a new name, then run this again.`,
  );
console.info(`STRIPE_AI_METER_EVENT_NAME=${meter.event_name}`);

// The metered price charges 0.0000001 cents (one nano-dollar) per unit.
const aiLookup = "texfolia_ai_usage_monthly";
const aiPriceId = process.env.STRIPE_AI_PRICE_ID;
let aiPrice = aiPriceId
  ? await stripe.prices.retrieve(aiPriceId, { expand: ["product"] })
  : (
      await stripe.prices.list({
        lookup_keys: [aiLookup],
        limit: 1,
        expand: ["data.product"],
      })
    ).data[0];
if (!aiPrice) {
  const product = await stripe.products.create(
    {
      name: "Texfolia AI usage",
      tax_code: stripeTaxCodes.ai,
      metadata: { plan: "ai" },
    },
    { idempotencyKey: `${aiLookup}_product` },
  );
  aiPrice = await stripe.prices.create(
    {
      product: product.id,
      lookup_key: aiLookup,
      currency: "usd",
      unit_amount_decimal: Stripe.Decimal.from("0.0000001"),
      tax_behavior: "exclusive",
      recurring: { interval: "month", usage_type: "metered", meter: meter.id },
      expand: ["product"],
    },
    { idempotencyKey: `${aiLookup}_price_${meter.id}` },
  );
}
validateAiPrice(aiPrice, { automaticTax });
if (aiPrice.recurring?.meter !== meter.id)
  throw new Error(
    `The AI price (${aiPrice.id}) uses meter ${aiPrice.recurring?.meter ?? "none"}, not ${meter.id} (${meterEventName}). Create a price on that meter and rotate STRIPE_AI_PRICE_ID.`,
  );
console.info(
  `STRIPE_AI_PRICE_ID=${aiPrice.id}${aiPriceId ? " (verified)" : ""}`,
);
