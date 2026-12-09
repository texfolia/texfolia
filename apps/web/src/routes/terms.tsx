import { createFileRoute } from "@tanstack/react-router";

import { pageHead } from "#/lib/head";
import { Terms } from "#/routes/terms/-components/terms";

export const Route = createFileRoute("/terms")({
  head: () =>
    pageHead({
      title: "Terms of service template | Texfolia",
      robots: "noindex, nofollow",
    }),
  component: Terms,
});
