import * as v from "valibot";

import { BillingError } from "#/features/billing/usage";
import {
  formatUsageRunsCsv,
  usagePeriods,
} from "#/features/billing/usage-analytics";
import { usageRunFiltersSchema } from "#/features/billing/usage-run-filters";
import { exportUsageRuns } from "#/features/billing/usage-runs.server";
import type { WebHttpHandler } from "#/lib/web-request.server";

export const handlers: Record<"GET", WebHttpHandler> = {
  GET: async ({ request, context }) => {
    const session = await context.auth.api.getSession({
      headers: request.headers,
      query: { disableCookieCache: true },
    });
    if (!session) return new Response("Unauthorized", { status: 401 });

    const search = Object.fromEntries(new URL(request.url).searchParams);
    const period = v.safeParse(v.picklist(usagePeriods), search.period);
    const filters = v.safeParse(usageRunFiltersSchema, {
      memberId: search.memberId || undefined,
      projectId: search.projectId || undefined,
      model: search.model || undefined,
      provider: search.provider || undefined,
      threadId: search.threadId || undefined,
    });
    if (!filters.success)
      return new Response("Invalid filters", { status: 400 });

    try {
      const page = await exportUsageRuns(context.db, {
        userId: session.user.id,
        organizationId: search.organizationId?.trim() || undefined,
        period: period.success ? period.output : "current_month",
        filters: filters.output,
      });
      const slug = page.organization
        ? page.organization.name
            .toLowerCase()
            .replaceAll(/[^a-z0-9]+/g, "-")
            .replaceAll(/^-|-$/g, "") || "team"
        : "personal";
      const date = new Date().toISOString().slice(0, 10);
      return new Response(formatUsageRunsCsv(page.runs, page.payerLabel), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="texfolia-ai-runs-${slug}-${page.period.id}-${date}.csv"`,
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    } catch (error) {
      if (error instanceof BillingError)
        return new Response(error.message, { status: error.status });
      throw error;
    }
  },
};
