import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Outlet, useLocation } from "@tanstack/react-router";

import { AppShell } from "#lib/components/app-shell.tsx";
import { navigationQuery } from "#lib/projects/projects.functions.ts";
import { requireSignIn } from "#lib/require-sign-in.ts";

const isProject = (pathname: string) => pathname.startsWith("/project/");

export const Route = createFileRoute("/_app")({
  beforeLoad: ({ context, location }) => {
    // A share link opens its project for people who are not signed in.
    if (!isProject(location.pathname)) requireSignIn({ context, location });
  },
  loader: async ({ context }) => {
    if (context.user)
      await context.queryClient.ensureQueryData(navigationQuery);
  },
  component: AppLayout,
});

function AppLayout() {
  const { user } = Route.useRouteContext();
  return user ? <SignedIn userName={user.name || user.email} /> : <Outlet />;
}

function SignedIn({ userName }: { userName: string }) {
  const { recentProjects, usageMeters } =
    useSuspenseQuery(navigationQuery).data;
  const mode = useLocation({
    select: ({ pathname }) => (isProject(pathname) ? "rail" : "expanded"),
  });
  return (
    <AppShell
      mode={mode}
      userName={userName}
      recentProjects={recentProjects}
      usageMeters={usageMeters}
    >
      <Outlet />
    </AppShell>
  );
}
