import { createFileRoute } from "@tanstack/react-router";

import { pageHead } from "#/lib/head";
import { Brand } from "#/routes/brand/-components/brand";

export const Route = createFileRoute("/brand")({
  head: () =>
    pageHead({
      title: "Brand guidelines | Texfolia",
      description:
        "How to write the Texfolia name, the colors and typeface the brand uses, and the rules for referring to Texfolia.",
    }),
  component: Brand,
});
