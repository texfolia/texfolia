import { queryOptions } from "@tanstack/react-query";
import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { isAPIError } from "better-auth/api";
import { env } from "cloudflare:workers";
import { and, desc, eq, ne } from "drizzle-orm";
import * as v from "valibot";

import {
  type BillingInterval,
  billingIntervals,
  formatPrice,
  topUpUsd,
} from "#lib/billing/pricing.ts";
import { RequestError } from "#lib/request-error.ts";
import {
  ENDED_STATUSES,
  getPrepaidBalanceNanos,
  isEntitled,
  readAutoRefillConfig,
  saveAutoRefillConfig,
} from "#lib/server/billing/ledger.ts";
import { getStripeClient } from "#lib/server/billing/stripe-client.ts";
import {
  assertNoPlan,
  requirePlanPrice,
  startPrepaidTopUpCheckout,
} from "#lib/server/billing/stripe.ts";
import {
  previewAnnual,
  previewSeat,
  setBillingInterval,
  syncSeats as syncSeatsWithMembers,
} from "#lib/server/billing/subscriptions.ts";
import {
  creditEntry,
  organization,
  subscription,
} from "#lib/server/db/schema.ts";
import {
  listUserOrganizations,
  resolveUserOrganization,
  type UserOrganization,
} from "#lib/server/organizations.ts";
import { requireUser } from "#lib/server/projects/request.ts";
import type { RequestContext } from "#lib/server/services.ts";

const manages = ({ role }: UserOrganization) =>
  role === "owner" || role === "admin";

const loadBilling = createServerFn()
  .validator(v.optional(v.string()))
  .handler(async ({ context, data: requestedId }) => {
    const { db } = context;
    const managed = (
      await listUserOrganizations(db, requireUser(context).id)
    ).filter(manages);
    const active =
      managed.find(({ id }) => id === requestedId) ??
      managed.find(({ isPersonal }) => isPersonal) ??
      managed[0];
    if (!active) return null;

    const subscriptions = await db
      .select()
      .from(subscription)
      .where(eq(subscription.referenceId, active.id))
      .orderBy(desc(subscription.periodEnd))
      .limit(5);
    const balanceNanos = await getPrepaidBalanceNanos(db, active.id);
    const autoRefill = await readAutoRefillConfig(db, active.id);
    const [row] = await db
      .select({ stripeCustomerId: organization.stripeCustomerId })
      .from(organization)
      .where(eq(organization.id, active.id));
    const credits = await db
      .select()
      .from(creditEntry)
      .where(
        and(
          eq(creditEntry.accountId, active.id),
          eq(creditEntry.state, "settled"),
          ne(creditEntry.kind, "usage"),
        ),
      )
      .orderBy(desc(creditEntry.createdAt))
      .limit(20);
    const current =
      subscriptions.find(({ status }) => isEntitled(status)) ??
      subscriptions[0];

    return {
      organization: active,
      organizations: managed.map(({ id, name, isPersonal }) => ({
        id,
        name: isPersonal ? "Personal" : name,
      })),
      plan: current?.plan ?? "free",
      status: current?.status ?? "active",
      isSubscribed: Boolean(
        current?.status && !ENDED_STATUSES.includes(current.status),
      ),
      isEntitled: isEntitled(current?.status),
      seats: current?.paidSeats ?? current?.seats ?? active.memberCount,
      interval: (current?.billingInterval === "year"
        ? "year"
        : "month") as BillingInterval,
      periodEnd: current?.periodEnd?.toISOString() ?? null,
      isEnding: Boolean(current?.cancelAtPeriodEnd || current?.cancelAt),
      becomesMonthly:
        current?.billingInterval === "year" &&
        Boolean(current.stripeScheduleId),
      isCustomer: Boolean(current?.stripeCustomerId ?? row?.stripeCustomerId),
      balanceUsd: (Number(balanceNanos) / 1e9).toFixed(2),
      credits: credits.map(({ id, kind, amountNanos, details, createdAt }) => ({
        id,
        label:
          kind === "refund"
            ? "Refund"
            : details?.auto
              ? "Auto-refill"
              : "Credit added",
        amountNanos: Number(amountNanos),
        createdAt: createdAt.toISOString(),
      })),
      autoRefill: {
        enabled: autoRefill.enabled,
        thresholdUsd: Math.round(autoRefill.thresholdCents / 100),
        amountUsd: Math.round(autoRefill.amountCents / 100),
        lastError: autoRefill.lastError,
      },
      stripeEnabled: Boolean(getStripeClient()),
    };
  });

export type Billing = NonNullable<Awaited<ReturnType<typeof loadBilling>>>;

/** An organization's plan and credit, or the personal one's by default. */
export const billingQuery = (organizationId?: string) =>
  queryOptions({
    queryKey: ["billing", organizationId ?? null],
    queryFn: ({ signal }) => loadBilling({ data: organizationId, signal }),
  });

/** Resolves an organization whose billing the person can change. */
async function requireBillingAdmin(
  context: RequestContext,
  organizationId: string,
) {
  const organization = await resolveUserOrganization(
    context.db,
    requireUser(context).id,
    organizationId,
  );
  if (!organization || !manages(organization))
    throw new RequestError(
      403,
      "Only workspace owners or admins can manage billing.",
    );
  return organization;
}

function requireStripe() {
  const stripe = getStripeClient();
  if (!stripe) throw new RequestError(400, "Stripe is not configured.");
  return stripe;
}

const billingUrl = (organizationId: string) =>
  `${env.ORIGIN}/settings/billing?${new URLSearchParams({ organizationId })}`;

const organizationId = v.pipe(v.string(), v.minLength(1));
const billingInterval = v.picklist(billingIntervals);

const planOf = ({ isPersonal }: UserOrganization) =>
  isPersonal ? "pro" : "team";

/** Opens a Stripe page to buy or manage a plan. Returns its address. */
export const openStripe = createServerFn({ method: "POST" })
  .validator(
    v.variant("page", [
      v.object({
        page: v.literal("checkout"),
        organizationId,
        interval: billingInterval,
      }),
      v.object({ page: v.literal("portal"), organizationId }),
    ]),
  )
  .handler(async ({ context, data }) => {
    const organization = await requireBillingAdmin(
      context,
      data.organizationId,
    );
    const stripe = requireStripe();
    const headers = getRequestHeaders();
    const returnUrl = billingUrl(organization.id);
    const scope = {
      customerType: "organization",
      referenceId: organization.id,
      returnUrl,
      disableRedirect: true,
    } as const;
    async function startCheckout(interval: BillingInterval) {
      const plan = planOf(organization);
      await assertNoPlan(context.db, stripe, organization.id);
      await requirePlanPrice(stripe, env, plan, interval);
      return context.auth.api.upgradeSubscription({
        headers,
        body: {
          ...scope,
          plan,
          annual: interval === "year",
          seats: plan === "team" ? organization.memberCount : 1,
          successUrl: returnUrl,
          cancelUrl: returnUrl,
        },
      });
    }
    try {
      const { url } = await (data.page === "portal"
        ? context.auth.api.createBillingPortal({ headers, body: scope })
        : startCheckout(data.interval));
      if (url) return url;
    } catch (cause) {
      if (!isAPIError(cause)) throw cause;
      throw new RequestError(cause.statusCode, cause.message);
    }
    throw new RequestError(502, "Could not open Stripe. Try again.");
  });

/** What switching a monthly plan to annual charges now, in cents. */
export const quoteAnnual = createServerFn()
  .validator(organizationId)
  .handler(async ({ context, data }) => {
    const organization = await requireBillingAdmin(context, data);
    const stripe = requireStripe();
    return previewAnnual(
      context.db,
      stripe,
      organization.id,
      await requirePlanPrice(stripe, env, planOf(organization), "year"),
    );
  });

/** Switches between monthly and annual. Returns an invoice to pay, if any. */
export const changeInterval = createServerFn({ method: "POST" })
  .validator(v.object({ organizationId, interval: billingInterval }))
  .handler(async ({ context, data: { organizationId, interval } }) => {
    const organization = await requireBillingAdmin(context, organizationId);
    const stripe = requireStripe();
    return setBillingInterval(
      context.db,
      stripe,
      organization.id,
      interval,
      await requirePlanPrice(stripe, env, planOf(organization), interval),
    );
  });

/** Starts buying prepaid credit. Returns the address of the checkout. */
export const buyCredit = createServerFn({ method: "POST" })
  .validator(
    v.object({
      organizationId,
      amountUsd: v.number(),
      saveCard: v.boolean(),
    }),
  )
  .handler(async ({ context, data }) => {
    const organization = await requireBillingAdmin(
      context,
      data.organizationId,
    );
    const { min, max } = topUpUsd;
    if (!(data.amountUsd >= min && data.amountUsd <= max))
      throw new RequestError(
        400,
        `Enter a top-up amount between ${formatPrice(min)} and ${formatPrice(max)}.`,
      );
    const amountCents = Math.round(data.amountUsd * 100);
    const { url } = await startPrepaidTopUpCheckout(
      context.db,
      requireStripe(),
      {
        organizationId: organization.id,
        email: requireUser(context).email,
        name: organization.name,
        amountCents,
        savePaymentMethod: data.saveCard,
        origin: env.ORIGIN,
      },
    );
    if (!url) throw new RequestError(502, "Could not start top-up checkout.");
    return url;
  });

export const syncSeats = createServerFn({ method: "POST" })
  .validator(organizationId)
  .handler(async ({ context, data }) => {
    const { id } = await requireBillingAdmin(context, data);
    await syncSeatsWithMembers(context.db, requireStripe(), id);
  });

/** What inviting one more person costs, or null where members are free. */
export const quoteSeat = createServerFn()
  .validator(organizationId)
  .handler(async ({ context, data }) => {
    const { id } = await requireBillingAdmin(context, data);
    const stripe = getStripeClient();
    return (stripe && (await previewSeat(context.db, stripe, id))) ?? null;
  });

export const saveAutoRefill = createServerFn({ method: "POST" })
  .validator(
    v.object({
      organizationId,
      enabled: v.boolean(),
      thresholdUsd: v.pipe(v.number(), v.minValue(1)),
      amountUsd: v.pipe(v.number(), v.minValue(topUpUsd.min)),
    }),
  )
  .handler(async ({ context, data }) => {
    const { id } = await requireBillingAdmin(context, data.organizationId);
    await saveAutoRefillConfig(context.db, id, {
      enabled: data.enabled,
      thresholdCents: Math.round(data.thresholdUsd * 100),
      amountCents: Math.round(data.amountUsd * 100),
      lastError: null,
    });
  });
