import { createFileRoute } from "@tanstack/react-router";

import {
  OrganizationError,
  OrganizationsPage,
} from "#/components/organizations/organizations-page";
import { getOrganizations } from "#/lib/organization.functions";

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
