import { useHead } from "@solidjs/web";
import { For, Show } from "solid-js";

import { SiteLayout } from "~/components/site/site-layout";
import type { PolicySection } from "~/lib/policy-text";

import marketing from "~/styles/marketing.module.css";

export function Policy(props: { title: string; sections: PolicySection[] }) {
  useHead(() => [
    { tag: "title", props: { children: `${props.title} template | Texfolia` } },
    { tag: "meta", props: { name: "robots", content: "noindex, nofollow" } },
  ]);
  return (
    <SiteLayout>
      <main id="main" class={[marketing.width, "max-w-3xl py-12 sm:py-18"]}>
        <h1 class="text-4xl font-medium tracking-[-0.045em] sm:text-5xl">
          {props.title}
        </h1>
        <aside class="border-border text-muted-foreground my-8 border-l-2 pl-5 text-sm leading-relaxed">
          <h2 class="text-foreground font-medium">Placeholder for review</h2>
          <p class="mt-2">
            This page is an unapproved template, not a final release policy.
            Product descriptions are draft copy. Sections marked “To be
            completed” still need final wording and approval.
          </p>
          <p class="mt-2">Effective date: Not set</p>
        </aside>
        <nav class="my-10" aria-label="On this page">
          <ul class="grid gap-3 text-sm sm:grid-cols-2">
            <For each={props.sections}>
              {(section) => (
                <li>
                  <a
                    class="underline decoration-current/30 underline-offset-4 hover:decoration-current"
                    href={`#${section.id}`}
                    target="_self"
                  >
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
              class="border-border mt-10 grid scroll-mt-6 gap-4 border-t pt-8"
              id={section.id}
            >
              <h2 class="text-2xl font-medium tracking-tight">
                {section.title}
              </h2>
              <For each={section.paragraphs}>
                {(paragraph) => (
                  <p class="text-foreground leading-relaxed text-pretty [overflow-wrap:anywhere]">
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
    </SiteLayout>
  );
}
