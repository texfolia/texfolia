import { getRouteApi } from "@tanstack/react-router";
import { SidebarProvider, useSidebar } from "@texfolia/ui/components/sidebar";

import { SettingsProvider } from "#/lib/settings/settings-provider";
import {
  ShortcutScope,
  useAppShortcut,
} from "#/lib/shortcuts/shortcuts-provider";
import { ThemeProvider } from "#/lib/theme/theme-provider";
import { ProjectList } from "#/routes/projects/-components/project-list";
import { ProjectsProvider } from "#/routes/projects/-components/projects-provider";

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
