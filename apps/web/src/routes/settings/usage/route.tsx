import { createFileRoute } from "@tanstack/react-router";

import { getUsageDashboard } from "#/lib/billing/billing.functions";
import { type UsagePeriod, usagePeriods } from "#/lib/billing/usage-analytics";
import { clientLazy } from "#/lib/client-lazy";

const UsagePage = clientLazy(
  import.meta.env.SSR
    ? null
    : async () =>
        (await import("#/routes/settings/usage/-components/usage-page"))
          .UsagePage,
);

const UsageError = clientLazy(
  import.meta.env.SSR
    ? null
    : async () =>
        (await import("#/routes/settings/usage/-components/usage-page"))
          .UsageError,
);

type UsageSearch = {
  organizationId?: string;
  period?: UsagePeriod;
};

function validateUsageSearch(search: Record<string, unknown>): UsageSearch {
  const organizationId =
    typeof search.organizationId === "string" && search.organizationId
      ? search.organizationId
      : undefined;
  const period =
    typeof search.period === "string" &&
    (usagePeriods as readonly string[]).includes(search.period)
      ? (search.period as UsagePeriod)
      : undefined;
  return { organizationId, period };
}

export const Route = createFileRoute("/settings/usage")({
  validateSearch: validateUsageSearch,
  loaderDeps: ({ search }) => ({
    organizationId: search.organizationId,
    period: search.period,
  }),
  loader: ({ deps }) => getUsageDashboard({ data: deps }),
  head: () => ({ meta: [{ title: "Usage | Texfolia" }] }),
  component: UsagePage,
  errorComponent: UsageError,
});
