import { createFileRoute, notFound } from "@tanstack/react-router";
import { starterCatalog } from "@texfolia/templates/catalog";

import { pageHead } from "#/lib/head";
import { TemplatePage } from "#/routes/templates/-components/template-page";

export const Route = createFileRoute("/templates/$templateId")({
  loader: ({ params }) => {
    const starter = starterCatalog.find(({ id }) => id === params.templateId);
    if (!starter) throw notFound();
    return starter;
  },
  head: ({ loaderData }) =>
    pageHead(
      loaderData
        ? {
            title: `${loaderData.title} LaTeX template | Texfolia`,
            description: `${loaderData.description} Start a project from this template in Texfolia.`,
          }
        : { title: "Template not found | Texfolia", robots: "noindex" },
    ),
  component: TemplatePage,
});
