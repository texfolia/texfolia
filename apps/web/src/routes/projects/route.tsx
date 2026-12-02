import { createFileRoute, redirect } from "@tanstack/react-router";

import { getPaymentIssues } from "#/lib/billing/billing.functions";
import { getProjects } from "#/lib/projects/project.functions";
import { ProjectsPage } from "#/routes/projects/-components/projects-page";

export const Route = createFileRoute("/projects")({
  ssr: false,
  // Always return the key: the router keeps raw search values a validator omits.
  validateSearch: (search: Record<string, unknown>): { view?: "trash" } => ({
    view: search.view === "trash" ? "trash" : undefined,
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
        search: {
          redirectTo: location.pathname,
        },
      });
    }

    return { user };
  },
  loader: async ({ context }) => {
    // Loaders are part of every page's first bundle; the store is not.
    const [initial, { createProjectsStore }, paymentIssues] = await Promise.all(
      [
        getProjects(),
        import("#/providers/projects-provider"),
        // A billing outage must not keep people from their projects.
        getPaymentIssues().catch(() => []),
      ],
    );
    const store = createProjectsStore({ initial, ownerId: context.user.id });
    await store.projects.preload();
    return { store, paymentIssues };
  },
  component: ProjectsPage,
});
