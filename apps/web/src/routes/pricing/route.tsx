import { createFileRoute } from "@tanstack/react-router";

import { pageHead } from "#/lib/head";
import { Pricing } from "#/routes/pricing/-components/pricing";

export const Route = createFileRoute("/pricing")({
  head: () => pageHead({ title: "Pricing | Texfolia" }),
  component: Pricing,
});
