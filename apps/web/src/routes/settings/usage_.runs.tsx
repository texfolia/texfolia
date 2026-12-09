import { createFileRoute } from "@tanstack/react-router";
import * as v from "valibot";

import { UsageRunsView } from "#/components/settings/usage-runs";
import { getUsageRuns } from "#/lib/billing/billing.functions";
import {
  usagePeriods,
  usageRunFiltersSchema,
} from "#/lib/billing/usage-analytics";

const searchSchema = v.object({
  organizationId: v.optional(
    v.pipe(v.string(), v.minLength(1), v.maxLength(200)),
  ),
  period: v.optional(v.picklist(usagePeriods)),
  ...usageRunFiltersSchema.entries,
});

function UsageRunsPage() {
  const page = Route.useLoaderData();
  const search = Route.useSearch();
  return (
    <UsageRunsView
      // A new search starts again from its first page.
      key={JSON.stringify(search)}
      page={page}
      search={search}
    />
  );
}

export const Route = createFileRoute("/settings/usage_/runs")({
  // Drops what does not parse rather than failing the page.
  validateSearch: (search: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(searchSchema.entries).flatMap(([key, schema]) => {
        const parsed = v.safeParse(schema, search[key]);
        return parsed.success && parsed.output !== undefined
          ? [[key, parsed.output]]
          : [];
      }),
    ) as v.InferOutput<typeof searchSchema>,
  loaderDeps: ({ search }) => search,
  loader: ({ deps: { organizationId, period, ...filters } }) =>
    getUsageRuns({ data: { organizationId, period, filters } }),
  head: () => ({ meta: [{ title: "AI runs | Texfolia" }] }),
  component: UsageRunsPage,
});
