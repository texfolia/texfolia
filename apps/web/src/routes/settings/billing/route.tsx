import { createFileRoute } from "@tanstack/react-router";

import { billingSearch } from "#/lib/billing/billing-search";
import { getBilling } from "#/lib/billing/billing.functions";
import {
  BillingError,
  BillingRoutePage,
} from "#/routes/settings/billing/-components/billing-page";

export const Route = createFileRoute("/settings/billing")({
  ssr: false,
  validateSearch: billingSearch,
  loaderDeps: ({ search }) => ({ organizationId: search.organizationId }),
  loader: ({ deps }) => getBilling({ data: deps }),
  head: () => ({ meta: [{ title: "Billing | Texfolia" }] }),
  component: BillingRoutePage,
  errorComponent: BillingError,
});
