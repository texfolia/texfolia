import { IconArrowLeft } from "@tabler/icons-react";
import {
  createFileRoute,
  redirect,
  Link,
  Outlet,
} from "@tanstack/react-router";

import { settingsLinks } from "#/lib/settings/settings-navigation";
import { SettingsProvider } from "#/lib/settings/settings-provider";
import {
  settingsNavItem,
  SettingsSidebar,
} from "#/lib/settings/settings-sidebar";
import { ThemeProvider } from "#/lib/theme/theme-provider";

function SettingsLayout() {
  const { user } = Route.useRouteContext();
  return (
    <ThemeProvider userId={user.id}>
      <SettingsProvider userId={user.id}>
        <div className="bg-background text-foreground min-h-svh">
          <header className="flex min-h-16 items-center justify-between gap-4 border-b px-5 sm:px-8">
            <Link
              to="/projects"
              className="flex shrink-0 items-center gap-2 text-sm hover:underline"
            >
              <IconArrowLeft aria-hidden="true" className="size-4" />
              Back to projects
            </Link>
            <span className="text-muted-foreground truncate text-sm">
              {user.email}
            </span>
          </header>
          <div className="grid min-h-[calc(100svh-4rem)] grid-rows-[auto_1fr] md:grid-cols-[14rem_minmax(0,1fr)] md:grid-rows-1">
            <SettingsSidebar className="px-4 py-5 sm:px-6 md:px-4 md:py-8">
              <div className="md:sticky md:top-8">
                <h1 className="mb-4 px-3 text-xl font-semibold tracking-tight">
                  Settings
                </h1>
                <nav
                  aria-label="Settings"
                  className="grid grid-cols-2 gap-1 sm:grid-cols-4 md:grid-cols-1"
                >
                  {settingsLinks.map(({ to, label, icon: Icon }) => (
                    <Link key={to} to={to} className={settingsNavItem}>
                      <Icon aria-hidden="true" />
                      {label}
                    </Link>
                  ))}
                </nav>
              </div>
            </SettingsSidebar>
            <main
              id="main-content"
              className="mx-auto w-full max-w-6xl min-w-0 px-5 py-6 sm:px-8 md:py-8"
            >
              <Outlet />
            </main>
          </div>
        </div>
      </SettingsProvider>
    </ThemeProvider>
  );
}

export const Route = createFileRoute("/settings")({
  ssr: false,
  beforeLoad: ({ context, location }) => {
    if (!context.appUser)
      throw redirect({ to: "/login", search: { redirectTo: location.href } });
    return { user: context.appUser };
  },
  head: () => ({ meta: [{ title: "Settings | Texfolia" }] }),
  component: SettingsLayout,
});
