import { stripe, type SubscriptionOptions } from "@better-auth/stripe";
import { APIError, createAuthMiddleware } from "better-auth/api";
import type { Member } from "better-auth/plugins/organization";
import type Stripe from "stripe";

// Checkout, the customer portal and Stripe webhooks are Better Auth Stripe
// plugin endpoints. createAuth installs the plugin and its policy.
import { type PaidPlan, plans } from "~/features/billing/plans";
import { isOrgAdmin } from "~/lib/auth/organization-roles";

/** Stripe Tax product codes for Texfolia's SaaS plans. */
export const stripeTaxCodes = {
  pro: "txcd_10103000",
  team: "txcd_10103001",
} as const;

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
  plan: PaidPlan,
  price: Stripe.Price,
  { automaticTax = false } = {},
) {
  const config = plans[plan];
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
  onStripeEvent,
  onPlanChange,
}: {
  stripeClient: Stripe;
  webhookSecret: string;
  proPriceId: string;
  teamPriceId: string;
  createCustomerOnSignUp?: boolean;
  /** Enable Stripe Tax on Checkout Sessions (requires Stripe Tax enabled in Dashboard). */
  automaticTax?: boolean;
  onStripeEvent?: (event: Stripe.Event) => Promise<void>;
  /** Called with the user or organization whose subscription changed. */
  onPlanChange?: (referenceId: string) => Promise<void>;
}) {
  return stripe({
    stripeClient,
    stripeWebhookSecret: webhookSecret,
    createCustomerOnSignUp,
    organization: { enabled: true },
    async onEvent(event) {
      await onStripeEvent?.(event);
    },
    subscription: {
      enabled: true,
      authorizeReference: authorizeOrganizationBilling,
      plans: [
        { ...plans.pro, priceId: proPriceId },
        { ...plans.team, priceId: teamPriceId, seatPriceId: teamPriceId },
      ],
      async onSubscriptionComplete({ subscription }) {
        await onPlanChange?.(subscription.referenceId);
      },
      async onSubscriptionCreated({ subscription }) {
        await onPlanChange?.(subscription.referenceId);
      },
      async onSubscriptionCancel({ subscription }) {
        await onPlanChange?.(subscription.referenceId);
      },
      async onSubscriptionUpdate({ subscription }) {
        await onPlanChange?.(subscription.referenceId);
      },
      async onSubscriptionDeleted({ subscription }) {
        await onPlanChange?.(subscription.referenceId);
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
