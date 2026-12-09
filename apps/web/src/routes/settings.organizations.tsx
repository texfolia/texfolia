import {
  createFileRoute,
  type ErrorComponentProps,
} from "@tanstack/react-router";

import { clientLazy } from "#/lib/client-lazy";
import { getOrganizations } from "#/lib/organizations/organization.functions";

const OrganizationsPage = clientLazy(
  import.meta.env.SSR
    ? null
    : async () =>
        (
          await import("#/routes/settings/organizations/-components/organizations-page")
        ).OrganizationsPage,
);

const OrganizationError = clientLazy<ErrorComponentProps>(
  import.meta.env.SSR
    ? null
    : async () =>
        (
          await import("#/routes/settings/organizations/-components/organizations-page")
        ).OrganizationError,
);

export const Route = createFileRoute("/settings/organizations")({
  // The router keeps raw search values that a validator omits.
  validateSearch: (
    search: Record<string, unknown>,
  ): { organizationId?: string } => ({
    organizationId:
      typeof search.organizationId === "string" && search.organizationId
        ? search.organizationId
        : undefined,
  }),
  loaderDeps: ({ search }) => ({ organizationId: search.organizationId }),
  loader: ({ deps }) => getOrganizations({ data: deps }),
  head: () => ({ meta: [{ title: "Organizations | Texfolia" }] }),
  component: OrganizationsPage,
  errorComponent: OrganizationError,
});
