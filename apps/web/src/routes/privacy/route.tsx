import { createFileRoute } from "@tanstack/react-router";

import { pageHead } from "#/lib/head";
import { Privacy } from "#/routes/privacy/-components/privacy";

export const Route = createFileRoute("/privacy")({
  head: () =>
    pageHead({
      title: "Privacy policy template | Texfolia",
      robots: "noindex, nofollow",
    }),
  component: Privacy,
});
