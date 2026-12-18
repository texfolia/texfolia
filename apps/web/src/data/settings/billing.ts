import { query } from "@solidjs/router";
import * as v from "valibot";

import {
  billingOverview,
  saveOrganizationAiCap,
} from "~/data/billing/overview";
import {
  requirePrepaidManager,
  saveAutoRefill,
} from "~/data/billing/prepaid-payments.server";
import { dollarCapSchema } from "~/lib/ai/schema";
import { requireSession } from "~/lib/auth/session";
import { startTopUp } from "~/lib/billing/prepaid-payments.server";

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

  const search = new URLSearchParams();
  if (organizationId) search.set("organizationId", organizationId);
  const { db, userId } = await requireSession(`/settings/billing?${search}`);
  const overview = await billingOverview(db, {
    userId,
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
  const { db, userId } = await requireSession("/settings/billing");
  await saveOrganizationAiCap(db, {
    userId,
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
  const { db, userId } = await requireSession("/settings/billing");
  const scope = await requirePrepaidManager(db, userId, data.organizationId);
  return startTopUp(db, scope, data);
}

export async function setPrepaidAutoRefill(input: {
  organizationId?: string;
  settings: { thresholdCents: number; amountCents: number } | null;
}) {
  "use server";
  const data = v.parse(autoRefillSchema, input);
  const { db, userId } = await requireSession("/settings/billing");
  const scope = await requirePrepaidManager(db, userId, data.organizationId);
  await saveAutoRefill(db, scope, data.settings);
}

export type PrepaidOverview = NonNullable<
  Awaited<ReturnType<typeof readBilling>>
>["prepaid"];

export const loadBilling = query(readBilling, "billing");
