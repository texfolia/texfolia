import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Outlet } from "@tanstack/react-router";

import { AppShell } from "#lib/components/app-shell.tsx";
import { LoadingScreen } from "#lib/components/loading-screen.tsx";
import { navigationQuery } from "#lib/projects/projects.functions.ts";
import { requireSignIn } from "#lib/require-sign-in.ts";

export const Route = createFileRoute("/_app")({
  // The browser draws the app, in one go, once the loading screen is done.
  ssr: "data-only",
  beforeLoad: ({ context, location }) => requireSignIn({ context, location }),
  loader: ({ context }) => context.queryClient.ensureQueryData(navigationQuery),
  pendingComponent: LoadingScreen,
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
