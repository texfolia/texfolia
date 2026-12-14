import { query } from "@solidjs/router";
import * as v from "valibot";

import { dollarCapSchema } from "~/features/ai/schema";
import {
  billingOverview,
  saveOrganizationAiCap,
} from "~/features/billing/overview";
import {
  requirePrepaidManager,
  saveAutoRefill,
  startTopUp,
} from "~/features/billing/prepaid-payments.server";
import { loginRedirect, readSession, requestEvent } from "~/lib/auth/session";

const billingScope = v.object({
  organizationId: v.nullable(v.pipe(v.string(), v.minLength(1))),
  topUpId: v.nullable(v.pipe(v.string(), v.uuid())),
});

const organizationIdSchema = v.optional(v.pipe(v.string(), v.minLength(1)));

// Stripe accepts USD card charges from 50 cents up to eight digits in cents.
const paymentAmount = v.pipe(
  v.number(),
  v.safeInteger(),
  v.minValue(50),
  v.maxValue(99_999_999),
);

const checkoutSchema = v.object({
  organizationId: organizationIdSchema,
  id: v.pipe(v.string(), v.uuid()),
  amountCents: paymentAmount,
  savePaymentMethod: v.boolean(),
});

const autoRefillSchema = v.object({
  organizationId: organizationIdSchema,
  settings: v.nullable(
    v.object({
      thresholdCents: v.pipe(
        v.number(),
        v.safeInteger(),
        v.minValue(0),
        v.maxValue(99_999_999),
      ),
      amountCents: paymentAmount,
    }),
  ),
});

const organizationCapSchema = v.object({
  organizationId: v.pipe(v.string(), v.minLength(1)),
  dollars: dollarCapSchema,
});

export async function readBilling(
  organizationId: string | null,
  topUpId: string | null,
) {
  "use server";
  const args = v.safeParse(billingScope, { organizationId, topUpId });
  if (!args.success) return null;

  const event = requestEvent();
  const session = await (event.locals.session ??= readSession(event));
  if (!session) {
    const search = new URLSearchParams();
    if (organizationId) search.set("organizationId", organizationId);
    throw loginRedirect(`/settings/billing?${search}`);
  }

  const overview = await billingOverview(event.locals.web.db, {
    userId: session.user.id,
    organizationId: args.output.organizationId ?? undefined,
    topUpId: args.output.topUpId ?? undefined,
  });
  return {
    organizations: overview.organizations,
    selected: overview.selected,
    canManage: overview.canManage,
    ai: overview.ai,
    prepaid: overview.prepaid,
    subscriptions: overview.subscriptions.map(
      ({ plan, status, cancelAtPeriodEnd }) => ({
        plan,
        status,
        cancelAtPeriodEnd,
      }),
    ),
  };
}

export async function saveOrganizationCap(
  organizationId: string,
  dollars: number,
) {
  "use server";
  const data = v.parse(organizationCapSchema, { organizationId, dollars });
  const event = requestEvent();
  const session = await (event.locals.session ??= readSession(event));
  if (!session) throw loginRedirect("/settings/billing");
  await saveOrganizationAiCap(event.locals.web.db, {
    userId: session.user.id,
    organizationId: data.organizationId,
    dollars: data.dollars,
  });
}

export async function createPrepaidCheckout(input: {
  organizationId?: string;
  id: string;
  amountCents: number;
  savePaymentMethod: boolean;
}) {
  "use server";
  const data = v.parse(checkoutSchema, input);
  const event = requestEvent();
  const session = await (event.locals.session ??= readSession(event));
  if (!session) throw loginRedirect("/settings/billing");
  const scope = await requirePrepaidManager(
    event.locals.web.db,
    session.user.id,
    data.organizationId,
  );
  return startTopUp(event.locals.web.db, scope, data);
}

export async function setPrepaidAutoRefill(input: {
  organizationId?: string;
  settings: { thresholdCents: number; amountCents: number } | null;
}) {
  "use server";
  const data = v.parse(autoRefillSchema, input);
  const event = requestEvent();
  const session = await (event.locals.session ??= readSession(event));
  if (!session) throw loginRedirect("/settings/billing");
  const scope = await requirePrepaidManager(
    event.locals.web.db,
    session.user.id,
    data.organizationId,
  );
  await saveAutoRefill(event.locals.web.db, scope, data.settings);
}

export type PrepaidOverview = NonNullable<
  Awaited<ReturnType<typeof readBilling>>
>["prepaid"];

export const loadBilling = query(readBilling, "billing");
