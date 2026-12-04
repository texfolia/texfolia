import { getRouteApi, Link, useRouter } from "@tanstack/react-router";
import { Button } from "@texfolia/ui/components/button";

import { UsageDashboardView } from "#/routes/settings/usage/-components/usage-dashboard";

const route = getRouteApi("/settings/usage");

export function UsageError({ error }: { error: unknown }) {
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

export function UsagePage() {
  const dashboard = route.useLoaderData();
  const navigate = route.useNavigate();
  const search = route.useSearch();

  return (
    <UsageDashboardView
      key={`${dashboard.organization?.id ?? "personal"}-${dashboard.period.id}`}
      dashboard={dashboard}
      onSelectPeriod={(period) => {
        void navigate({
          search: {
            organizationId: search.organizationId,
            period,
          },
        });
      }}
    />
  );
}
