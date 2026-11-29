import { createFileRoute } from "@tanstack/react-router";

import { Privacy } from "#/components/marketing/privacy";
import { pageHead } from "#/lib/head";

export const Route = createFileRoute("/privacy")({
  head: () =>
    pageHead({
      title: "Privacy policy template | Texfolia",
      robots: "noindex, nofollow",
    }),
  component: Privacy,
});
