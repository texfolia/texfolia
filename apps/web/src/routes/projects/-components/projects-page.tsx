import { getRouteApi } from "@tanstack/react-router";
import { SidebarProvider, useSidebar } from "@texfolia/ui/components/sidebar";

import { ProjectsProvider } from "#/providers/projects-provider";
import { SettingsProvider } from "#/providers/settings-provider";
import { ShortcutScope, useAppShortcut } from "#/providers/shortcuts-provider";
import { ThemeProvider } from "#/providers/theme-provider";
import { ProjectList } from "#/routes/projects/-components/project-list";

const route = getRouteApi("/projects");

export function ProjectsPage() {
  const { store, paymentIssues } = route.useLoaderData();
  const { user } = route.useRouteContext();
  const { view, template } = route.useSearch();
  return (
    <ThemeProvider userId={user.id}>
      <ProjectsProvider store={store}>
        <SettingsProvider userId={user.id}>
          <ShortcutScope scope="projects">
            <SidebarProvider>
              <SidebarShortcut />
              <ProjectList
                user={user}
                view={view}
                template={template}
                paymentIssues={paymentIssues}
              />
            </SidebarProvider>
          </ShortcutScope>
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
