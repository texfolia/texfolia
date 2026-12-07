import { createServerFn } from "@tanstack/react-start";
import * as v from "valibot";

import { ensureSession } from "#/features/auth/auth.functions";
import { dollarCapSchema } from "#/lib/ai/schema";

import { usagePeriods } from "./usage-analytics";

export const getBilling = createServerFn({ method: "GET" })
  .validator(
    v.object({
      organizationId: v.optional(v.pipe(v.string(), v.minLength(1))),
    }),
  )
  .handler(async ({ data, context }) => {
    const session = await ensureSession();
    // Loaded on demand so the Stripe SDK stays out of the client bundle.
    const { billingOverview } = await import("./overview");
    return billingOverview(context.db, {
      userId: session.user.id,
      organizationId: data.organizationId,
    });
  });

/** Failed payments the signed-in user can fix, for the workspace banner. */
export const getPaymentIssues = createServerFn({ method: "GET" }).handler(
  async ({ context }) => {
    const session = await ensureSession();
    const { paymentIssues } = await import("./overview");
    return paymentIssues(context.db, session.user.id);
  },
);

export const getUsageDashboard = createServerFn({ method: "GET" })
  .validator(
    v.object({
      organizationId: v.optional(v.pipe(v.string(), v.minLength(1))),
      period: v.optional(v.picklist(usagePeriods)),
    }),
  )
  .handler(async ({ data, context }) => {
    const session = await ensureSession();
    const { getUsageDashboard } = await import("./usage-analytics.server");
    return getUsageDashboard(context.db, {
      userId: session.user.id,
      organizationId: data.organizationId,
      period: data.period,
    });
  });

export const saveOrganizationCap = createServerFn({ method: "POST" })
  .validator(
    v.object({
      organizationId: v.pipe(v.string(), v.minLength(1)),
      dollars: dollarCapSchema,
    }),
  )
  .handler(async ({ data, context }) => {
    const session = await ensureSession();
    const { saveOrganizationAiCap } = await import("./overview");
    await saveOrganizationAiCap(context.db, {
      userId: session.user.id,
      organizationId: data.organizationId,
      dollars: data.dollars,
    });
  });
