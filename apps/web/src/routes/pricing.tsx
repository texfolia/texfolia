import { createFileRoute } from "@tanstack/react-router";

import { Pricing } from "#/components/marketing/pricing";
import { pageHead } from "#/lib/head";

export const Route = createFileRoute("/pricing")({
  head: () => pageHead({ title: "Pricing | Texfolia" }),
  component: Pricing,
});
