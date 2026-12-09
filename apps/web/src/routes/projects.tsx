import { createFileRoute, redirect } from "@tanstack/react-router";
import { SidebarProvider, useSidebar } from "@texfolia/ui/components/sidebar";
import { useEffect, useState } from "react";

import { ProjectList } from "#/components/projects/project-list";
import { ProjectsProvider } from "#/components/projects/projects-provider";
import { getPaymentIssues } from "#/lib/billing/billing.functions";
import { getProjects } from "#/lib/projects/project.functions";
import { SettingsProvider } from "#/lib/settings/settings-provider";
import {
  ShortcutScope,
  useAppShortcut,
} from "#/lib/shortcuts/shortcuts-provider";
import { ThemeProvider } from "#/lib/theme/theme-provider";

function ProjectsPage() {
  const { store, paymentIssues: paymentIssuesPromise } = Route.useLoaderData();
  const { user } = Route.useRouteContext();
  const { view, template } = Route.useSearch();
  const [paymentIssues, setPaymentIssues] = useState<
    Awaited<typeof paymentIssuesPromise>
  >([]);
  useEffect(() => {
    let active = true;
    void paymentIssuesPromise.then((issues) => {
      if (active) setPaymentIssues(issues);
    });
    return () => {
      active = false;
    };
  }, [paymentIssuesPromise]);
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

export const Route = createFileRoute("/projects")({
  ssr: false,
  // Always return the key: the router keeps raw search values a validator omits.
  validateSearch: (
    search: Record<string, unknown>,
  ): { view?: "trash"; template?: string } => ({
    view: search.view === "trash" ? "trash" : undefined,
    // A starter id from a /templates page; the dialog opens on it.
    template:
      typeof search.template === "string" &&
      /^[a-z0-9-]{1,64}$/.test(search.template)
        ? search.template
        : undefined,
  }),
  head: () => ({
    meta: [
      {
        title: "Projects | Texfolia",
      },
    ],
  }),
  beforeLoad: ({ location, context }) => {
    const user = context.appUser;
    if (!user) {
      throw redirect({
        to: "/login",
        // Keep the search, so a template chosen signed out survives sign-in.
        search: { redirectTo: location.href },
      });
    }

    return { user };
  },
  loader: async ({ context }) => {
    if (import.meta.env.SSR) throw new Error("Client-only route");
    // A billing outage or slow check must not block people from their projects.
    const paymentIssues = getPaymentIssues().catch(() => []);
    // Loaders are part of every page's first bundle; the store is not.
    const [initial, { createProjectsStore }] = await Promise.all([
      getProjects(),
      import("#/components/projects/projects-provider"),
    ]);
    const store = createProjectsStore({ initial, ownerId: context.user.id });
    await store.projects.preload();
    return { store, paymentIssues };
  },
  component: ProjectsPage,
});
