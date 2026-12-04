import { createFileRoute } from "@tanstack/react-router";

import { pageHead } from "#/lib/head";
import { TemplatesPage } from "#/routes/templates/-components/templates-page";

export const Route = createFileRoute("/templates/")({
  head: () =>
    pageHead({
      title: "LaTeX templates | Texfolia",
      description:
        "Start a LaTeX project from an article, two-column article, thesis, or Beamer slides. Free to use, ready to compile.",
    }),
  component: TemplatesPage,
});
