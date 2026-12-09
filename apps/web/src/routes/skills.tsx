import { createFileRoute } from "@tanstack/react-router";

import { pageHead } from "#/lib/head";
import { Skills } from "#/routes/skills/-components/skills";

export const Route = createFileRoute("/skills")({
  head: () =>
    pageHead({
      title: "Agent skills for LaTeX | Texfolia",
      description:
        "Open-source skills that teach coding agents to write, fix, and lay out LaTeX: equations, tables, figures, TikZ, Beamer, bibliographies, and more.",
    }),
  component: Skills,
});
