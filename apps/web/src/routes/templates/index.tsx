import { useHead } from "@solidjs/web";
import { For } from "solid-js";

import { starterCatalog } from "#/lib/templates/catalog";

export default function Templates() {
  useHead({ tag: "title", props: { children: "LaTeX templates | Texfolia" } });
  return (
    <main class="mx-auto max-w-5xl px-6 py-12">
      <a class="text-sm underline" href="/">
        Texfolia
      </a>
      <h1 class="mt-3 text-4xl font-semibold tracking-tight">Templates</h1>
      <p class="text-muted-foreground mt-3">
        Start from a LaTeX layout that already compiles.
      </p>
      <ul class="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
        <For each={starterCatalog}>
          {(starter) => (
            <li>
              <a
                href={`/templates/${starter.id}`}
                class="border-border hover:border-control-strong grid gap-3 rounded-lg border bg-white p-3"
              >
                <img
                  class="aspect-[3/4] w-full object-cover object-top"
                  src={starter.preview}
                  alt=""
                  loading="lazy"
                />
                <h2 class="font-semibold">{starter.title}</h2>
                <p class="text-muted-foreground text-sm">
                  {starter.description}
                </p>
              </a>
            </li>
          )}
        </For>
      </ul>
    </main>
  );
}
