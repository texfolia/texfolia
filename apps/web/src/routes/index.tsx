import { createFileRoute } from "@tanstack/react-router";

import { Home } from "#/components/marketing/home";
import { pageHead } from "#/lib/head";

export const Route = createFileRoute("/")({
  head: () => pageHead({ title: "Space for your next great paper | Texfolia" }),
  component: Home,
});
