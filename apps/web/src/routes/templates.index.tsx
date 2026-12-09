import { createFileRoute, Link } from "@tanstack/react-router";
import { starterCatalog } from "@texfolia/templates/catalog";

import { Page } from "#/components/page";
import { TemplatePreview } from "#/components/templates/template-preview";
import { pageHead } from "#/lib/head";

function TemplatesPage() {
  return (
    <Page>
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-7xl scroll-mt-(--site-header-height) px-6 py-16 sm:px-8 sm:py-24"
      >
        <h1 className="font-heading text-5xl font-semibold tracking-tight sm:text-6xl">
          Templates
        </h1>
        <p className="text-muted-foreground mt-6 max-w-xl text-lg leading-relaxed">
          Start from a layout that already compiles. Every template is free to
          use, and your project carries no license terms from it.
        </p>
        <ul className="mt-14 grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
          {starterCatalog.map((starter) => (
            <li key={starter.id}>
              <Link
                to="/templates/$templateId"
                params={{ templateId: starter.id }}
                className="group flex flex-col gap-3 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current"
              >
                <TemplatePreview
                  starter={starter}
                  className="transition-shadow group-hover:shadow-md"
                />
                <span className="text-lg font-medium underline-offset-4 group-hover:underline">
                  {starter.title}
                </span>
                <span className="text-muted-foreground text-sm leading-relaxed">
                  {starter.description}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </main>
    </Page>
  );
}

export const Route = createFileRoute("/templates/")({
  head: () =>
    pageHead({
      title: "LaTeX templates | Texfolia",
      description:
        "Start a LaTeX project from an article, two-column article, thesis, or Beamer slides. Free to use, ready to compile.",
    }),
  component: TemplatesPage,
});
