import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Outlet } from "@tanstack/react-router";

import { AppShell } from "#lib/components/app-shell.tsx";
import { navigationQuery } from "#lib/projects/projects.functions.ts";
import { requireSignIn } from "#lib/require-sign-in.ts";

export const Route = createFileRoute("/_app")({
  beforeLoad: ({ context, location }) => requireSignIn({ context, location }),
  loader: ({ context }) => context.queryClient.ensureQueryData(navigationQuery),
  component: AppLayout,
});

function AppLayout() {
  const { user } = Route.useRouteContext();
  const { recentProjects, usageMeters } =
    useSuspenseQuery(navigationQuery).data;
  return (
    <AppShell
      userName={user.name || user.email}
      recentProjects={recentProjects}
      usageMeters={usageMeters}
    >
      <Outlet />
    </AppShell>
  );
}
