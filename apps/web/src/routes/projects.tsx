import { createFileRoute, redirect } from "@tanstack/react-router";

import { getPaymentIssues } from "#/lib/billing/billing.functions";
import { clientLazy } from "#/lib/client-lazy";
import { getProjects } from "#/lib/projects/project.functions";

const ProjectsPage = clientLazy(
  import.meta.env.SSR
    ? null
    : async () =>
        (await import("#/routes/projects/-components/projects-page"))
          .ProjectsPage,
);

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
      import("#/routes/projects/-components/projects-provider"),
    ]);
    const store = createProjectsStore({ initial, ownerId: context.user.id });
    await store.projects.preload();
    return { store, paymentIssues };
  },
  component: ProjectsPage,
});
