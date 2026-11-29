import { getRouteApi } from "@tanstack/react-router";

import { ProjectList } from "#/components/projects/project-list";
import { SidebarProvider, useSidebar } from "#/components/ui/sidebar";
import { ProjectsProvider } from "#/providers/projects-provider";
import { SettingsProvider } from "#/providers/settings-provider";
import { useAppShortcut } from "#/providers/shortcuts-provider";
import { ThemeProvider } from "#/providers/theme-provider";

const route = getRouteApi("/projects");

export function ProjectsPage() {
  const { store } = route.useLoaderData();
  const { user } = route.useRouteContext();
  const { view } = route.useSearch();
  return (
    <ThemeProvider userId={user.id}>
      <ProjectsProvider store={store}>
        <SettingsProvider userId={user.id}>
          <SidebarProvider>
            <SidebarShortcut />
            <ProjectList user={user} view={view} />
          </SidebarProvider>
        </SettingsProvider>
      </ProjectsProvider>
    </ThemeProvider>
  );
}

function SidebarShortcut() {
  const { toggleSidebar } = useSidebar();
  useAppShortcut("sidebar", toggleSidebar);
  return null;
}
