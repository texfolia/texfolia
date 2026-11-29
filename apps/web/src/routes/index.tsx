import { createFileRoute } from "@tanstack/react-router";

import { pageHead } from "#/lib/head";
import { Home } from "#/routes/-components/home";

export const Route = createFileRoute("/")({
  head: () => pageHead({ title: "Space for your next great paper | Texfolia" }),
  component: Home,
});
