import { createFileRoute } from "@tanstack/react-router";

import type { UsageRunsSearch } from "#/components/settings/usage-format";
import { UsageRunsView } from "#/components/settings/usage-runs";
import { getUsageRuns } from "#/lib/billing/billing.functions";
import {
  type UsagePeriod,
  usagePeriods,
  usageRunFilterKeys,
} from "#/lib/billing/usage-analytics";

const text = (value: unknown) =>
  typeof value === "string" && value.length > 0 && value.length <= 200
    ? value
    : undefined;

// Drops what does not parse rather than failing the page. Plain checks, not
// Valibot: route options load on every page.
function validateRunsSearch(search: Record<string, unknown>) {
  const result: UsageRunsSearch = {};
  const organizationId = text(search.organizationId);
  if (organizationId) result.organizationId = organizationId;
  if ((usagePeriods as readonly unknown[]).includes(search.period))
    result.period = search.period as UsagePeriod;
  for (const key of usageRunFilterKeys) {
    const value = text(search[key]);
    if (value) result[key] = value;
  }
  return result;
}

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
  validateSearch: validateRunsSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ deps: { organizationId, period, ...filters } }) =>
    getUsageRuns({ data: { organizationId, period, filters } }),
  head: () => ({ meta: [{ title: "AI runs | Texfolia" }] }),
  component: UsageRunsPage,
});
