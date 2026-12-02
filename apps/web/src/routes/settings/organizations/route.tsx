import { createFileRoute } from "@tanstack/react-router";

import { getOrganizations } from "#/lib/organizations/organization.functions";
import {
  OrganizationError,
  OrganizationsPage,
} from "#/routes/settings/organizations/-components/organizations-page";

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
