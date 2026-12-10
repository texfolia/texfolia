import { createServerFn } from "@tanstack/react-start";
import * as v from "valibot";

import { dollarCapSchema } from "#/lib/ai/schema";
import { ensureSession } from "#/lib/auth/auth.functions";

import { usagePeriods } from "./usage-analytics";
import { usageRunFiltersSchema } from "./usage-run-filters";

export const getBilling = createServerFn({ method: "GET" })
  .validator(
    v.object({
      organizationId: v.optional(v.pipe(v.string(), v.minLength(1))),
      topUpId: v.optional(v.pipe(v.string(), v.uuid())),
    }),
  )
  .handler(async ({ data, context }) => {
    const session = await ensureSession();
    // Loaded on demand so the Stripe SDK stays out of the client bundle.
    const { billingOverview } = await import("./overview");
    return billingOverview(context.db, {
      userId: session.user.id,
      organizationId: data.organizationId,
      topUpId: data.topUpId,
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

const organizationIdSchema = v.optional(v.pipe(v.string(), v.minLength(1)));
const filterValue = v.optional(
  v.pipe(v.string(), v.minLength(1), v.maxLength(200)),
);

/** The models on offer, with the prices cache savings are estimated from. */
async function catalogModels() {
  const { aiConfig, gatewayModels } = await import("#/lib/ai/gateway.server");
  return gatewayModels(aiConfig());
}

export const getUsageDashboard = createServerFn({ method: "GET" })
  .validator(
    v.object({
      organizationId: organizationIdSchema,
      period: v.optional(v.picklist(usagePeriods)),
      provider: filterValue,
    }),
  )
  .handler(async ({ data, context }) => {
    const session = await ensureSession();
    const { getUsageDashboard } = await import("./usage-analytics.server");
    return getUsageDashboard(context.db, {
      userId: session.user.id,
      organizationId: data.organizationId,
      period: data.period,
      provider: data.provider,
      models: catalogModels,
    });
  });

export const getUsageRuns = createServerFn({ method: "GET" })
  .validator(
    v.object({
      organizationId: organizationIdSchema,
      period: v.optional(v.picklist(usagePeriods)),
      filters: v.optional(usageRunFiltersSchema),
      cursor: v.optional(v.pipe(v.string(), v.maxLength(500))),
    }),
  )
  .handler(async ({ data, context }) => {
    const session = await ensureSession();
    const { getUsageRuns } = await import("./usage-runs.server");
    return getUsageRuns(context.db, { userId: session.user.id, ...data });
  });

export const getUsageRunRequests = createServerFn({ method: "GET" })
  .validator(
    v.object({
      organizationId: organizationIdSchema,
      runId: v.pipe(v.string(), v.maxLength(100)),
    }),
  )
  .handler(async ({ data, context }) => {
    const session = await ensureSession();
    const { getUsageRunRequests } = await import("./usage-runs.server");
    return getUsageRunRequests(context.db, {
      userId: session.user.id,
      ...data,
    });
  });

export const saveOrganizationAiMember = createServerFn({ method: "POST" })
  .validator(
    v.object({
      organizationId: v.pipe(v.string(), v.minLength(1)),
      memberId: v.pipe(v.string(), v.minLength(1), v.maxLength(200)),
      assistantEnabled: v.boolean(),
      monthlyCapDollars: v.nullable(dollarCapSchema),
    }),
  )
  .handler(async ({ data, context }) => {
    const session = await ensureSession();
    const { saveOrganizationAiMember } = await import("./ai-controls");
    await saveOrganizationAiMember(context.db, {
      userId: session.user.id,
      ...data,
    });
  });

export const saveOrganizationAiModels = createServerFn({ method: "POST" })
  .validator(
    v.object({
      organizationId: v.pipe(v.string(), v.minLength(1)),
      models: v.nullable(
        v.pipe(
          v.array(v.pipe(v.string(), v.minLength(1), v.maxLength(200))),
          v.minLength(1, "Allow at least one model, or turn the AI agent off."),
          v.maxLength(500),
        ),
      ),
    }),
  )
  .handler(async ({ data, context }) => {
    const session = await ensureSession();
    const { saveOrganizationAiModels } = await import("./ai-controls");
    const { BillingError } = await import("./usage");
    if (data.models) {
      const offered = new Set((await catalogModels()).map((model) => model.id));
      if (data.models.some((model) => !offered.has(model)))
        throw new BillingError(
          "A model you chose is no longer available. Reload and try again.",
          400,
        );
    }
    await saveOrganizationAiModels(context.db, {
      userId: session.user.id,
      ...data,
    });
  });

export const saveOrganizationAiChatTitles = createServerFn({
  method: "POST",
})
  .validator(
    v.object({
      organizationId: v.pipe(v.string(), v.minLength(1)),
      privateChatTitlesVisible: v.boolean(),
    }),
  )
  .handler(async ({ data, context }) => {
    const session = await ensureSession();
    const { saveOrganizationAiChatTitles } = await import("./ai-controls");
    await saveOrganizationAiChatTitles(context.db, {
      userId: session.user.id,
      ...data,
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

// Stripe accepts USD card charges from 50 cents up to eight digits in cents.
const paymentAmount = v.pipe(
  v.number(),
  v.safeInteger(),
  v.minValue(50),
  v.maxValue(99_999_999),
);

export const createPrepaidCheckout = createServerFn({ method: "POST" })
  .validator(
    v.object({
      organizationId: organizationIdSchema,
      id: v.pipe(v.string(), v.uuid()),
      amountCents: paymentAmount,
      savePaymentMethod: v.boolean(),
    }),
  )
  .handler(async ({ data, context }) => {
    const session = await ensureSession();
    const { requirePrepaidManager, startTopUp } =
      await import("./prepaid-payments.server");
    const scope = await requirePrepaidManager(
      context.db,
      session.user.id,
      data.organizationId,
    );
    return startTopUp(context.db, scope, data);
  });

export const setPrepaidAutoRefill = createServerFn({ method: "POST" })
  .validator(
    v.object({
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
    }),
  )
  .handler(async ({ data, context }) => {
    const session = await ensureSession();
    const { requirePrepaidManager, saveAutoRefill } =
      await import("./prepaid-payments.server");
    const scope = await requirePrepaidManager(
      context.db,
      session.user.id,
      data.organizationId,
    );
    await saveAutoRefill(context.db, scope, data.settings);
  });
