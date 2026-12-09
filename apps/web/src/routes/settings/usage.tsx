import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { Button } from "@texfolia/ui/components/button";

import { UsageDashboardView } from "#/components/settings/usage-dashboard";
import { getUsageDashboard } from "#/lib/billing/billing.functions";
import { type UsagePeriod, usagePeriods } from "#/lib/billing/usage-analytics";

function UsageError({ error }: { error: unknown }) {
  const router = useRouter();
  const message =
    error instanceof Error
      ? error.message
      : "We couldn't load usage data for this account.";
  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-xl font-semibold">Usage unavailable</h2>
      <p className="text-muted-foreground text-sm">{message}</p>
      <div className="flex flex-wrap gap-3">
        <Button onClick={() => void router.invalidate()}>Try again</Button>
        <Button
          variant="outline"
          render={<Link to="/settings/usage" search={{}} />}
        >
          Open personal usage
        </Button>
      </div>
    </div>
  );
}

function UsagePage() {
  const dashboard = Route.useLoaderData();
  const navigate = Route.useNavigate();
  const search = Route.useSearch();

  return (
    <UsageDashboardView
      key={`${dashboard.organization?.id ?? "personal"}-${dashboard.period.id}-${dashboard.ai.provider ?? ""}`}
      dashboard={dashboard}
      onSelectPeriod={(period) => {
        void navigate({ search: { ...search, period } });
      }}
      onSelectProvider={(provider) => {
        void navigate({ search: { ...search, provider } });
      }}
    />
  );
}

type UsageSearch = {
  organizationId?: string;
  period?: UsagePeriod;
  provider?: string;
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
  const provider =
    typeof search.provider === "string" && search.provider
      ? search.provider.slice(0, 200)
      : undefined;
  return { organizationId, period, provider };
}

export const Route = createFileRoute("/settings/usage")({
  validateSearch: validateUsageSearch,
  loaderDeps: ({ search }) => ({
    organizationId: search.organizationId,
    period: search.period,
    provider: search.provider,
  }),
  loader: ({ deps }) => getUsageDashboard({ data: deps }),
  head: () => ({ meta: [{ title: "Usage | Texfolia" }] }),
  component: UsagePage,
  errorComponent: UsageError,
});
