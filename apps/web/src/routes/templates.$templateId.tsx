import { createFileRoute, notFound, Link } from "@tanstack/react-router";
import { starterCatalog } from "@texfolia/templates/catalog";

import { Page } from "#/components/page";
import { TemplatePreview } from "#/components/templates/template-preview";
import { pageHead } from "#/lib/head";
import { linkButton } from "#/lib/link-button";

const engineNames: Record<string, string> = {
  pdflatex: "pdfLaTeX",
  xelatex: "XeLaTeX",
  lualatex: "LuaLaTeX",
};

function TemplatePage() {
  const starter = Route.useLoaderData();
  const details = [
    ["Engine", engineNames[starter.engine] ?? starter.engine],
    ["Main file", starter.main],
    ["Files", String(starter.paths.length)],
    ["License", "CC0 1.0 (public domain)"],
  ] as const;
  return (
    <Page>
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-7xl scroll-mt-(--site-header-height) px-6 py-16 sm:px-8 sm:py-24"
      >
        <Link
          to="/templates"
          className="text-muted-foreground hover:text-foreground rounded-sm text-sm underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current"
        >
          ← All templates
        </Link>
        <div className="mt-8 grid gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,28rem)] lg:grid-rows-[auto_1fr] lg:gap-x-16">
          <div className="min-w-0">
            <h1 className="font-heading text-5xl font-semibold tracking-tight sm:text-6xl">
              {starter.title}
            </h1>
            <p className="text-muted-foreground mt-6 max-w-xl text-lg leading-relaxed">
              {starter.description}
            </p>
            <div className="mt-10 flex flex-col gap-3">
              <Link
                to="/projects"
                search={{ template: starter.id }}
                className={linkButton({ size: "lg", className: "self-start" })}
              >
                Use this template
              </Link>
              <p className="text-muted-foreground text-sm">
                Creates a new project from it. You’ll sign in first if you
                haven’t.
              </p>
            </div>
          </div>
          <TemplatePreview
            starter={starter}
            eager
            className="w-full max-w-sm shadow-sm lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:max-w-none lg:self-start"
          />
          <div className="min-w-0">
            <dl className="grid max-w-xl grid-cols-[auto_minmax(0,1fr)] gap-x-8 gap-y-3 border-t pt-8 text-sm">
              {details.map(([term, value]) => (
                <div key={term} className="contents">
                  <dt className="text-muted-foreground">{term}</dt>
                  <dd className="break-words">{value}</dd>
                </div>
              ))}
            </dl>
            <section className="mt-12 max-w-xl">
              <h2 className="text-xl font-semibold">What’s inside</h2>
              <ul className="mt-4 flex flex-col gap-1.5 font-mono text-sm">
                {starter.paths.map((path) => (
                  <li key={path} className="break-all">
                    {path}
                  </li>
                ))}
              </ul>
            </section>
            <section className="mt-12 max-w-xl">
              <h2 className="text-xl font-semibold">On your computer</h2>
              <p className="text-muted-foreground mt-3 text-sm leading-relaxed">
                The <code className="text-foreground">texfolia</code> command
                line tool writes the same files into a local folder.
              </p>
              <pre className="bg-muted mt-4 overflow-x-auto rounded-lg px-4 py-3 text-sm">
                <code>{`texfolia init --template ${starter.id}`}</code>
              </pre>
            </section>
          </div>
        </div>
      </main>
    </Page>
  );
}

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
