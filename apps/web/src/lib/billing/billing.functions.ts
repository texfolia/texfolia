import { createServerFn } from "@tanstack/react-start";
import * as v from "valibot";

import { ensureSession } from "#/lib/auth.functions";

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
    const { billingOverview } = await import("./server");
    return billingOverview(context.db, {
      userId: session.user.id,
      organizationId: data.organizationId,
    });
  });

export const getUsageDashboard = createServerFn({ method: "GET" })
  .validator(
    v.object({
      organizationId: v.optional(v.pipe(v.string(), v.minLength(1))),
      period: v.optional(v.picklist(usagePeriods)),
    }),
  )
  .handler(async ({ data, context }) => {
    const session = await ensureSession();
    const { getUsageDashboard } = await import("./server");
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
      dollars: v.pipe(
        v.number(),
        v.finite(),
        v.minValue(0),
        v.maxValue(10_000),
        v.multipleOf(0.01),
      ),
    }),
  )
  .handler(async ({ data, context }) => {
    const session = await ensureSession();
    const { saveOrganizationAiCap } = await import("./server");
    await saveOrganizationAiCap(context.db, {
      userId: session.user.id,
      organizationId: data.organizationId,
      dollars: data.dollars,
    });
  });
