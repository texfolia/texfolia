import { query } from "@solidjs/router";
import * as v from "valibot";

import { aiConfig, gatewayModels } from "#/features/ai/gateway.server";
import { dollarCapSchema } from "#/features/ai/schema";
import { loginRedirect, readSession, requestEvent } from "#/lib/auth/session";
import {
  saveOrganizationAiChatTitles,
  saveOrganizationAiMember,
  saveOrganizationAiModels,
} from "#/features/billing/ai-controls";
import { saveOrganizationAiCap } from "#/features/billing/overview";
import {
  usagePeriods,
  usageRunFilterKeys,
} from "#/features/billing/usage-analytics";
import { getUsageDashboard } from "#/features/billing/usage-analytics.server";
import { usageRunFiltersSchema } from "#/features/billing/usage-run-filters";
import {
  getUsageRunRequests,
  getUsageRuns,
} from "#/features/billing/usage-runs.server";
import { saveAccountAiSettings } from "#/features/settings/account-settings.server";

const boundedText = v.pipe(v.string(), v.minLength(1), v.maxLength(200));
const organizationIdSchema = v.pipe(v.string(), v.minLength(1));
const rawSearchSchema = v.object({
  organizationId: v.fallback(v.optional(organizationIdSchema), undefined),
  period: v.fallback(v.optional(v.picklist(usagePeriods)), undefined),
  cursor: v.fallback(
    v.optional(v.pipe(v.string(), v.maxLength(500))),
    undefined,
  ),
});

export function usageSearch(search: string) {
  const values = Object.fromEntries(new URLSearchParams(search));
  const scope = v.parse(rawSearchSchema, values);
  const filters = v.parse(
    usageRunFiltersSchema,
    Object.fromEntries(
      usageRunFilterKeys.flatMap((key) => {
        const result = v.safeParse(boundedText, values[key]);
        return result.success ? [[key, result.output]] : [];
      }),
    ),
  );
  return { ...scope, filters };
}

async function usageSession(path: string) {
  const event = requestEvent();
  const session = await (event.locals.session ??= readSession(event));
  if (!session) throw loginRedirect(path);
  return { db: event.locals.web.db, userId: session.user.id };
}

async function catalog() {
  return gatewayModels(aiConfig());
}

export async function readUsage(search: string) {
  "use server";
  const { organizationId, period, filters } = usageSearch(search);
  const { db, userId } = await usageSession(`/settings/usage${search}`);
  return getUsageDashboard(db, {
    userId,
    organizationId,
    period,
    provider: filters.provider,
    models: catalog,
  });
}

export const loadUsage = query(readUsage, "account-usage");

export async function readUsageRuns(search: string) {
  "use server";
  const options = usageSearch(search);
  const { db, userId } = await usageSession(`/settings/usage/runs${search}`);
  return getUsageRuns(db, { userId, ...options });
}

export const loadUsageRuns = query(readUsageRuns, "account-usage-runs");

export async function readRunRequests(input: {
  organizationId?: string;
  runId: string;
}) {
  "use server";
  const args = v.parse(
    v.object({
      organizationId: v.optional(organizationIdSchema),
      runId: v.pipe(v.string(), v.minLength(1), v.maxLength(100)),
    }),
    input,
  );
  const { db, userId } = await usageSession("/settings/usage/runs");
  return getUsageRunRequests(db, { userId, ...args });
}

const controlsSchema = v.variant("type", [
  v.object({ type: v.literal("personal-cap"), dollars: dollarCapSchema }),
  v.object({
    type: v.literal("cap"),
    organizationId: organizationIdSchema,
    dollars: dollarCapSchema,
  }),
  v.object({
    type: v.literal("member"),
    organizationId: organizationIdSchema,
    memberId: boundedText,
    assistantEnabled: v.boolean(),
    monthlyCapDollars: v.nullable(dollarCapSchema),
  }),
  v.object({
    type: v.literal("models"),
    organizationId: organizationIdSchema,
    models: v.nullable(
      v.pipe(v.array(boundedText), v.minLength(1), v.maxLength(500)),
    ),
  }),
  v.object({
    type: v.literal("titles"),
    organizationId: organizationIdSchema,
    privateChatTitlesVisible: v.boolean(),
  }),
]);

export type UsageControl = v.InferInput<typeof controlsSchema>;

export async function changeUsageControls(input: UsageControl) {
  "use server";
  const data = v.parse(controlsSchema, input);
  const { db, userId } = await usageSession("/settings/usage");
  const options = { ...data, userId };
  switch (options.type) {
    case "personal-cap":
      return saveAccountAiSettings(db, userId, {
        kind: "cap",
        dollars: options.dollars,
      });
    case "cap":
      return saveOrganizationAiCap(db, options);
    case "member":
      return saveOrganizationAiMember(db, options);
    case "models": {
      if (options.models) {
        const offered = new Set((await catalog()).map(({ id }) => id));
        if (options.models.some((model) => !offered.has(model)))
          throw new Error(
            "A selected model is no longer available. Reload the catalog.",
          );
      }
      return saveOrganizationAiModels(db, options);
    }
    case "titles":
      return saveOrganizationAiChatTitles(db, options);
  }
}
