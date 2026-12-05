import { createFileRoute, notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { useFumadocsLoader } from "fumadocs-core/source/client";
import { DocsLayout } from "fumadocs-ui/layouts/docs";
import {
  DocsBody,
  DocsDescription,
  DocsPage,
  DocsTitle,
} from "fumadocs-ui/layouts/docs/page";
import { Suspense, use } from "react";
import * as v from "valibot";

import { baseOptions, getMDXComponents } from "#/lib/docs/layout";
import { docs, source } from "#/lib/docs/source";
import { pageHead } from "#/lib/head";

export const Route = createFileRoute("/docs/$")({
  // The loader reads the content collection; split it out of the bundle every
  // page loads.
  codeSplitGroupings: [["loader"], ["component"]],
  loader: async ({ params }) => {
    const data = await loadPage({ data: params._splat?.split("/") ?? [] });
    await docs.getPage(data.path)?.preload();
    return data;
  },
  head: ({ loaderData }) =>
    loaderData
      ? pageHead({
          title: `${loaderData.title} | Texfolia Docs`,
          description: loaderData.description,
        })
      : {},
  component: Page,
});

const loadPage = createServerFn({ method: "GET" })
  .validator(v.array(v.string()))
  .handler(async ({ data: slugs }) => {
    const page = source.getPage(slugs.filter(Boolean));
    if (!page) throw notFound();
    return {
      path: page.path,
      title: page.data.title,
      description: page.data.description,
      pageTree: await source.serializePageTree(source.getPageTree()),
    };
  });

function Content({ path }: { path: string }) {
  const page = docs.getPage(path);
  if (!page) throw new Error(`Unknown docs page: ${path}`);
  const { toc } = use(page.load());
  const MDX = page.body;
  return (
    <DocsPage toc={toc}>
      <DocsTitle>{page.title}</DocsTitle>
      <DocsDescription>{page.description}</DocsDescription>
      <DocsBody>
        <MDX components={getMDXComponents()} />
      </DocsBody>
    </DocsPage>
  );
}

function Page() {
  const { path, pageTree } = useFumadocsLoader(Route.useLoaderData());
  return (
    <DocsLayout {...baseOptions()} tree={pageTree}>
      <Suspense>
        <Content path={path} />
      </Suspense>
    </DocsLayout>
  );
}
