import { useHead } from "@solidjs/web";
import { For, Show } from "solid-js";

import type { PolicySection } from "#/lib/policy-text";

export function Policy(props: { title: string; sections: PolicySection[] }) {
  useHead(() => [
    { tag: "title", props: { children: `${props.title} template | Texfolia` } },
    { tag: "meta", props: { name: "robots", content: "noindex, nofollow" } },
  ]);
  return (
    <main class="mx-auto max-w-3xl px-6 py-12">
      <a class="text-sm underline" href="/">
        Texfolia
      </a>
      <h1 class="mt-3 text-4xl font-semibold tracking-tight">{props.title}</h1>
      <aside class="border-control bg-muted mt-6 rounded-lg border p-4">
        <h2 class="font-semibold">Placeholder for review</h2>
        <p class="mt-2">
          This page is an unapproved template, not a final release policy.
          Product descriptions are draft copy. Sections marked “To be completed”
          still need final wording and approval.
        </p>
        <p class="mt-2">Effective date: Not set</p>
      </aside>
      <nav class="mt-6" aria-label="On this page">
        <ul class="grid gap-2 sm:grid-cols-2">
          <For each={props.sections}>
            {(section) => (
              <li>
                <a class="underline" href={`#${section.id}`}>
                  {section.title}
                </a>
              </li>
            )}
          </For>
        </ul>
      </nav>
      <For each={props.sections}>
        {(section) => (
          <section
            class="border-border mt-8 grid gap-3 border-t pt-4"
            id={section.id}
          >
            <h2 class="text-xl font-semibold">{section.title}</h2>
            <For each={section.paragraphs}>
              {(paragraph) => (
                <p class="leading-relaxed">
                  <Show when={paragraph.draft}>
                    <strong>To be completed.</strong>{" "}
                  </Show>
                  <For each={paragraph.content}>
                    {(part) =>
                      typeof part === "string" ? (
                        part
                      ) : (
                        <a class="underline" href={part.href}>
                          {part.label}
                        </a>
                      )
                    }
                  </For>
                </p>
              )}
            </For>
          </section>
        )}
      </For>
    </main>
  );
}
