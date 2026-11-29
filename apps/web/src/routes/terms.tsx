import { createFileRoute } from "@tanstack/react-router";

import { Terms } from "#/components/marketing/terms";
import { pageHead } from "#/lib/head";

export const Route = createFileRoute("/terms")({
  head: () =>
    pageHead({
      title: "Terms of service template | Texfolia",
      robots: "noindex, nofollow",
    }),
  component: Terms,
});
