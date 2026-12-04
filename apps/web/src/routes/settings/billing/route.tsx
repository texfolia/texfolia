import { createFileRoute } from "@tanstack/react-router";

import { getBilling } from "#/lib/billing/billing.functions";
import {
  BillingError,
  BillingRoutePage,
} from "#/routes/settings/billing/-components/billing-page";

export const Route = createFileRoute("/settings/billing")({
  ssr: false,
  // The router keeps raw values of omitted keys, so each is checked.
  validateSearch: ({
    plan,
    organizationId,
  }: Record<string, unknown>): {
    plan?: "pro" | "team";
    organizationId?: string;
  } => ({
    plan: plan === "pro" || plan === "team" ? plan : undefined,
    organizationId:
      typeof organizationId === "string" && organizationId
        ? organizationId
        : undefined,
  }),
  loaderDeps: ({ search }) => ({ organizationId: search.organizationId }),
  loader: ({ deps }) => getBilling({ data: deps }),
  head: () => ({ meta: [{ title: "Billing | Texfolia" }] }),
  component: BillingRoutePage,
  errorComponent: BillingError,
});
