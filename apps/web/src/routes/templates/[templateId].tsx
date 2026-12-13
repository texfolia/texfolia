import { useParams, type RouteDefinition } from "@solidjs/router";
import { httpStatus, useHead } from "@solidjs/web";
import { createMemo, For, Show } from "solid-js";

import { starterCatalog } from "#/lib/templates/catalog";

export const route = {
  preload: ({ params }) => {
    if (!starterCatalog.some(({ id }) => id === params.templateId))
      httpStatus(404);
  },
} satisfies RouteDefinition;

export default function Template() {
  const params = useParams();
  const template = createMemo(() =>
    starterCatalog.find(({ id }) => id === params.templateId),
  );
  useHead(() => ({
    tag: "title",
    props: {
      children: template()
        ? `${template()?.title} LaTeX template | Texfolia`
        : "Template not found | Texfolia",
    },
  }));

  return (
    <main class="mx-auto max-w-5xl px-6 py-12">
      <a class="text-sm underline" href="/templates">
        All templates
      </a>
      <Show
        when={template()}
        fallback={
          <h1 class="mt-3 text-3xl font-semibold">Template not found</h1>
        }
      >
        {(starter) => (
          <div class="mt-6 grid gap-8 md:grid-cols-[1fr_20rem]">
            <div>
              <h1 class="text-4xl font-semibold tracking-tight">
                {starter().title}
              </h1>
              <p class="text-muted-foreground mt-3">{starter().description}</p>
              <a
                class="primary mt-5"
                href={`/projects?${new URLSearchParams({ template: starter().id })}`}
              >
                Use this template
              </a>
              <dl class="mt-8 grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-sm">
                <dt>Engine</dt>
                <dd>{starter().engine}</dd>
                <dt>Main file</dt>
                <dd>{starter().main}</dd>
                <dt>License</dt>
                <dd>CC0 1.0 (public domain)</dd>
              </dl>
              <h2 class="mt-6 text-lg font-semibold">Files</h2>
              <ul class="mt-2 font-mono text-sm">
                <For each={starter().paths}>{(file) => <li>{file}</li>}</For>
              </ul>
            </div>
            <img
              class="border-border w-full border"
              src={starter().preview}
              alt={`First page of ${starter().title}`}
            />
          </div>
        )}
      </Show>
    </main>
  );
}
