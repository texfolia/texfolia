import { stripe, type SubscriptionOptions } from "@better-auth/stripe";
// Checkout, the customer portal and Stripe webhooks are Better Auth Stripe
// plugin endpoints. createAuth installs the plugin and its policy.
import { paidPlans } from "@texfolia/contracts/plans";
import { APIError, createAuthMiddleware } from "better-auth/api";
import type { Member } from "better-auth/plugins/organization";
import type Stripe from "stripe";

import type { AuditWriter } from "#/lib/audit/audit.server";
import { isOrgAdmin } from "#/lib/organizations/roles";

/** Stripe Tax product codes for Texfolia's SaaS plans and metered AI add-on. */
export const stripeTaxCodes = {
  pro: "txcd_10103000",
  team: "txcd_10103001",
  ai: "txcd_10103001",
} as const;

const allowedAiTaxCodes: ReadonlySet<string> = new Set([
  stripeTaxCodes.pro,
  stripeTaxCodes.team,
]);

/** Whether Stripe Automatic Tax is opted in for checkout and price validation. */
export function isStripeAutomaticTaxEnabled(
  value = process.env.STRIPE_AUTOMATIC_TAX,
) {
  return value?.trim().toLowerCase() === "true";
}

function productTaxCode(product: Stripe.Price["product"]) {
  if (typeof product === "string" || product.deleted) return null;
  return typeof product.tax_code === "string"
    ? product.tax_code
    : (product.tax_code?.id ?? null);
}

/** Validates a Stripe Pro or Team price, including tax fields when opted in. */
export function validatePlanPrice(
  plan: keyof typeof paidPlans,
  price: Stripe.Price,
  { automaticTax = false } = {},
) {
  const config = paidPlans[plan];
  if (
    !price.active ||
    price.currency !== "usd" ||
    price.unit_amount !== config.monthlyUsd * 100 ||
    price.recurring?.interval !== "month" ||
    price.recurring.interval_count !== 1 ||
    price.recurring.usage_type !== "licensed" ||
    price.billing_scheme !== "per_unit"
  ) {
    throw new Error(
      `The existing ${plan} price does not match the monthly plan`,
    );
  }
  if (!automaticTax) return;
  if (price.tax_behavior !== "exclusive") {
    throw new Error(
      `The ${plan} price (${price.id}) must have tax_behavior "exclusive" (found ${price.tax_behavior ?? "unset"}). Update it if "unspecified", or create a new price and rotate STRIPE_${plan.toUpperCase()}_PRICE_ID.`,
    );
  }
  const expectedTaxCode = stripeTaxCodes[plan];
  const actualTaxCode = productTaxCode(price.product);
  if (actualTaxCode !== expectedTaxCode) {
    throw new Error(
      `The ${plan} product must have tax_code "${expectedTaxCode}" (found ${actualTaxCode ?? "unset"}).`,
    );
  }
}

/** Validates the metered AI price, including tax fields when opted in. */
export function validateAiPrice(
  price: Stripe.Price,
  { automaticTax = false } = {},
) {
  if (
    !price.active ||
    price.currency !== "usd" ||
    Number(price.unit_amount_decimal) !== 0.0000001 ||
    price.recurring?.interval !== "month" ||
    price.recurring.interval_count !== 1 ||
    price.recurring.usage_type !== "metered" ||
    !price.recurring.meter
  ) {
    throw new Error(
      `The AI price (${price.id}) does not match the monthly USD metered nano-dollar plan`,
    );
  }
  if (!automaticTax) return;
  if (price.tax_behavior !== "exclusive") {
    throw new Error(
      `The AI price (${price.id}) must have tax_behavior "exclusive" (found ${price.tax_behavior ?? "unset"}). Update it if "unspecified", or create a new price and rotate STRIPE_AI_PRICE_ID.`,
    );
  }
  const actualTaxCode = productTaxCode(price.product);
  if (!actualTaxCode || !allowedAiTaxCodes.has(actualTaxCode)) {
    throw new Error(
      `The AI product must have a SaaS tax_code (${[...allowedAiTaxCodes].join(" or ")}; found ${actualTaxCode ?? "unset"}).`,
    );
  }
}

/** The default event name of the AI usage meter. */
export const defaultAiMeterEventName = "texfolia_ai_nanos";

/** How the AI usage meter must be set up: a raw sum of nano-dollars by customer ID. */
export const aiMeterSettings = {
  default_aggregation: { formula: "sum" },
  customer_mapping: { event_payload_key: "stripe_customer_id", type: "by_id" },
  value_settings: { event_payload_key: "value" },
} as const;

/** Whether a Stripe meter records AI usage the way metering reports it. */
export function isValidAiMeter(meter: Stripe.Billing.Meter, eventName: string) {
  return (
    meter.event_name === eventName &&
    meter.status === "active" &&
    meter.default_aggregation.formula ===
      aiMeterSettings.default_aggregation.formula &&
    meter.customer_mapping.event_payload_key ===
      aiMeterSettings.customer_mapping.event_payload_key &&
    meter.customer_mapping.type === aiMeterSettings.customer_mapping.type &&
    meter.value_settings.event_payload_key ===
      aiMeterSettings.value_settings.event_payload_key &&
    meter.event_time_window == null
  );
}

const stripeApiVersion = "2026-10-28.endive" as const;
const stripeClients = new Map<string, Promise<Stripe>>();

/** Shared Stripe client per API key, loaded lazily on first billing call. */
export function getStripeClient(apiKey: string): Promise<Stripe> {
  let client = stripeClients.get(apiKey);
  if (!client) {
    client = import("stripe").then(
      ({ default: StripeCtor }) =>
        new StripeCtor(apiKey, {
          apiVersion: stripeApiVersion,
          maxNetworkRetries: 0,
          timeout: 15_000,
        }),
    );
    stripeClients.set(apiKey, client);
  }
  return client;
}

/**
 * Synchronous Stripe client stand-in for Better Auth's Stripe plugin. Defers
 * importing the `stripe` SDK until an endpoint actually invokes a Stripe API
 * method, supporting both `await` and `for await` auto-pagination.
 */
export function getLazyStripeClient(apiKey: string): Stripe {
  const build = (path: readonly (string | symbol)[]): unknown =>
    new Proxy(function stripeMethod() {}, {
      get(_, key) {
        if (key === "then" || key === "catch" || key === "finally")
          return undefined;
        return build([...path, key]);
      },
      apply(_, _thisArg, args: unknown[]) {
        // Box the return value so `then` does not unwrap a Stripe ApiListPromise
        // before `[Symbol.asyncIterator]` can iterate all pages.
        const boxed = getStripeClient(apiKey).then((client) => {
          let parent: unknown = client;
          for (let i = 0; i < path.length - 1; i++)
            parent = Reflect.get(parent as object, path[i]!);
          const fn = Reflect.get(parent as object, path.at(-1)!);
          if (typeof fn !== "function")
            throw new TypeError(
              `Stripe.${path.map(String).join(".")} is not a function`,
            );
          return { value: Reflect.apply(fn, parent, args) };
        });
        const unwrapped = boxed.then(({ value }) => value);
        return Object.assign(unwrapped, {
          async *[Symbol.asyncIterator]() {
            const { value } = await boxed;
            yield* value as AsyncIterable<unknown>;
          },
        });
      },
    });
  return build([]) as Stripe;
}

type BillingRequest = {
  path?: string;
  body?: {
    plan?: unknown;
    customerType?: unknown;
    annual?: unknown;
    seats?: unknown;
  };
};

export function assertBillingScope(ctx: BillingRequest) {
  if (ctx.path !== "/subscription/upgrade") return;
  const { plan, customerType, annual, seats } = ctx.body ?? {};
  if (
    (plan !== "pro" && plan !== "team") ||
    (plan === "team" && customerType !== "organization") ||
    (plan === "pro" && customerType === "organization") ||
    annual ||
    (plan === "pro" && seats !== undefined && seats !== 1)
  ) {
    throw new APIError("BAD_REQUEST", {
      message:
        "Choose Pro for a personal account or Team for an organization. Plans are billed monthly; Team seats follow organization membership.",
    });
  }
}

export const enforceBillingScope = createAuthMiddleware(async (ctx) =>
  assertBillingScope(ctx),
);

// Nothing is left to renew in these, as in Better Auth's check of organizations.
const endedStatuses = new Set(["canceled", "incomplete", "incomplete_expired"]);

/**
 * Whether Stripe would keep billing this customer. One that is set to cancel
 * ends by itself.
 */
export async function hasRenewingSubscription(
  stripeClient: Stripe,
  customer: string,
) {
  for await (const subscription of stripeClient.subscriptions.list({
    customer,
    status: "all",
    limit: 100,
  }))
    if (
      !endedStatuses.has(subscription.status) &&
      !subscription.cancel_at_period_end &&
      !subscription.cancel_at
    )
      return true;
  return false;
}

const authorizeOrganizationBilling: NonNullable<
  SubscriptionOptions["authorizeReference"]
> = async ({ user, referenceId }, ctx) => {
  const customerType = ctx.body?.customerType ?? ctx.query?.customerType;
  if (customerType !== "organization") return referenceId === user.id;

  const membership = await ctx.context.adapter.findOne<Member>({
    model: "member",
    where: [
      { field: "organizationId", value: referenceId },
      { field: "userId", value: user.id },
    ],
  });

  return membership ? isOrgAdmin(membership.role) : false;
};

export function createBillingPlugin({
  stripeClient,
  webhookSecret,
  proPriceId,
  teamPriceId,
  createCustomerOnSignUp = true,
  automaticTax = false,
  onSubscriptionChange,
  onStripeEvent,
  onPlanChange,
  onAuditEvent,
  resolveOrganizationByCustomerId,
}: {
  stripeClient: Stripe;
  webhookSecret: string;
  proPriceId: string;
  teamPriceId: string;
  createCustomerOnSignUp?: boolean;
  /** Enable Stripe Tax on Checkout Sessions (requires Stripe Tax enabled in Dashboard). */
  automaticTax?: boolean;
  /** Called after a webhook reports a changed or deleted subscription. */
  onSubscriptionChange?: (stripeSubscriptionId: string) => Promise<void>;
  onStripeEvent?: (event: Stripe.Event) => Promise<void>;
  /** Called with the user or organization whose subscription changed. */
  onPlanChange?: (referenceId: string) => Promise<void>;
  /** Records organization-scoped billing events in the audit log. */
  onAuditEvent?: AuditWriter;
  /** Maps a Stripe customer ID to an organization ID (for invoice webhooks). */
  resolveOrganizationByCustomerId?: (
    stripeCustomerId: string,
  ) => Promise<string | null>;
}) {
  const recordSubscriptionStarted = async ({
    event,
    stripeSubscription,
    subscription,
  }: {
    event: { id: string };
    stripeSubscription: { id: string; status: string };
    subscription: {
      plan: string;
      referenceId: string;
      seats?: number;
      stripeCustomerId?: string;
    };
  }) => {
    if (!onAuditEvent || subscription.plan !== "team") return;
    await onAuditEvent({
      organizationId: subscription.referenceId,
      actorUserId: null,
      action: "billing.subscription_started",
      targetType: "subscription",
      targetId: stripeSubscription.id,
      metadata: {
        plan: subscription.plan,
        status: stripeSubscription.status,
        seats: subscription.seats,
        stripeSubscriptionId: stripeSubscription.id,
        stripeCustomerId: subscription.stripeCustomerId,
        stripeEventId: event.id,
      },
    });
  };
  return stripe({
    stripeClient,
    stripeWebhookSecret: webhookSecret,
    createCustomerOnSignUp,
    organization: { enabled: true },
    async onEvent(event) {
      await onStripeEvent?.(event);
      if (
        event.type === "customer.subscription.updated" ||
        event.type === "customer.subscription.deleted"
      )
        await onSubscriptionChange?.(event.data.object.id);
      if (event.type === "invoice.payment_failed" && onAuditEvent) {
        const invoice = event.data.object;
        const customerId =
          typeof invoice.customer === "string"
            ? invoice.customer
            : (invoice.customer?.id ?? null);
        if (customerId && resolveOrganizationByCustomerId) {
          const organizationId =
            await resolveOrganizationByCustomerId(customerId);
          if (organizationId) {
            await onAuditEvent({
              organizationId,
              actorUserId: null,
              action: "billing.payment_failed",
              targetType: "invoice",
              targetId: invoice.id,
              metadata: {
                stripeInvoiceId: invoice.id,
                stripeCustomerId: customerId,
                amountDue: invoice.amount_due,
                currency: invoice.currency,
                attemptCount: invoice.attempt_count,
                stripeEventId: event.id,
              },
            });
          }
        }
      }
    },
    subscription: {
      enabled: true,
      authorizeReference: authorizeOrganizationBilling,
      plans: [
        { name: "pro", priceId: proPriceId },
        { name: "team", priceId: teamPriceId, seatPriceId: teamPriceId },
      ],
      async onSubscriptionComplete(args) {
        await onPlanChange?.(args.subscription.referenceId);
        await recordSubscriptionStarted(args);
      },
      async onSubscriptionCreated(args) {
        await onPlanChange?.(args.subscription.referenceId);
        await recordSubscriptionStarted(args);
      },
      async onSubscriptionCancel({
        event,
        stripeSubscription,
        subscription,
        cancellationDetails,
      }) {
        await onPlanChange?.(subscription.referenceId);
        if (!onAuditEvent || subscription.plan !== "team") return;
        await onAuditEvent({
          organizationId: subscription.referenceId,
          actorUserId: null,
          action: "billing.subscription_cancel_scheduled",
          targetType: "subscription",
          targetId: stripeSubscription.id,
          metadata: {
            plan: subscription.plan,
            status: stripeSubscription.status,
            cancelAtPeriodEnd: stripeSubscription.cancel_at_period_end,
            reason: cancellationDetails?.reason ?? null,
            stripeSubscriptionId: stripeSubscription.id,
            stripeEventId: event.id,
          },
        });
      },
      async onSubscriptionUpdate({ event, stripeSubscription, subscription }) {
        await onPlanChange?.(subscription.referenceId);
        if (!onAuditEvent || subscription.plan !== "team") return;
        const previous =
          event.data && "previous_attributes" in event.data
            ? (event.data.previous_attributes as
                | Record<string, unknown>
                | undefined)
            : undefined;
        const seatsChanged = Boolean(
          previous && ("items" in previous || "quantity" in previous),
        );
        const becamePendingCancel = Boolean(
          previous &&
          (("cancel_at_period_end" in previous &&
            stripeSubscription.cancel_at_period_end) ||
            ("cancel_at" in previous && stripeSubscription.cancel_at)),
        );
        if (becamePendingCancel && !seatsChanged) return;
        await onAuditEvent({
          organizationId: subscription.referenceId,
          actorUserId: null,
          action: seatsChanged
            ? "billing.seats_updated"
            : "billing.subscription_updated",
          targetType: "subscription",
          targetId: stripeSubscription.id,
          metadata: {
            plan: subscription.plan,
            status: stripeSubscription.status,
            seats: subscription.seats,
            stripeSubscriptionId: stripeSubscription.id,
            stripeEventId: event.id,
          },
        });
      },
      async onSubscriptionDeleted({ event, stripeSubscription, subscription }) {
        await onPlanChange?.(subscription.referenceId);
        if (!onAuditEvent || subscription.plan !== "team") return;
        await onAuditEvent({
          organizationId: subscription.referenceId,
          actorUserId: null,
          action: "billing.subscription_canceled",
          targetType: "subscription",
          targetId: stripeSubscription.id,
          metadata: {
            plan: subscription.plan,
            status: "canceled",
            stripeSubscriptionId: stripeSubscription.id,
            stripeEventId: event.id,
          },
        });
      },
      ...(automaticTax
        ? {
            getCheckoutSessionParams: ({ subscription }) => ({
              params: {
                automatic_tax: { enabled: true },
                billing_address_collection: "required",
                tax_id_collection: { enabled: true },
                // Stripe requires both name and address to be "auto" when
                // tax_id_collection is enabled on an existing customer.
                // Better Auth's organization default omits name: "auto".
                ...(subscription.stripeCustomerId
                  ? { customer_update: { name: "auto", address: "auto" } }
                  : {}),
              },
            }),
          }
        : {}),
    },
  });
}
