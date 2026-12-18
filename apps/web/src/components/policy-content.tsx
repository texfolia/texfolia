import { useHead } from "@solidjs/web";
import { Separator } from "@ui-sdk/solid/separator";
import { For, Show } from "solid-js";

import { Card } from "~/components/ui/card";
import type { PolicySection } from "~/lib/policy-text";

import { Container } from "./site-section";

import styles from "./policy-content.module.css";
import marketing from "./site.module.css";

export function Policy(props: { title: string; sections: PolicySection[] }) {
  useHead(() => [
    { tag: "title", props: { children: `${props.title} template | Texfolia` } },
    { tag: "meta", props: { name: "robots", content: "noindex, nofollow" } },
  ]);

  return (
    <main id="main" class={[marketing.site, "py-12 sm:py-20"]}>
      <Container>
        <div class="grid gap-10 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-16">
          <aside class="lg:sticky lg:top-24 lg:self-start">
            <p class="text-foreground mb-3 px-2.5 text-xs font-medium">
              On this page
            </p>
            <nav aria-label="On this page">
              <ul class="grid gap-0.5">
                <For each={props.sections}>
                  {(section) => (
                    <li>
                      <a
                        class={styles.policyTocLink}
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
          </aside>

          <article class="max-w-2xl min-w-0">
            <h1 class={marketing.heroTitle}>{props.title}</h1>

            <Card class="text-muted-foreground mt-8 text-sm leading-relaxed">
              <div>
                <h2 class="text-foreground font-medium">
                  Placeholder for review
                </h2>
                <p class="mt-2">
                  This page is an unapproved template, not a final release
                  policy. Product descriptions are draft copy. Sections marked
                  &ldquo;To be completed&rdquo; still need final wording and
                  approval.
                </p>
                <p class="text-foreground mt-2 font-mono text-xs">
                  Effective date: Not set
                </p>
              </div>
            </Card>

            <div class="mt-10 grid gap-10">
              <For each={props.sections}>
                {(section) => (
                  <section class="grid scroll-mt-24 gap-4" id={section.id}>
                    <Separator decorative class="mb-2" />
                    <h2 class="text-foreground text-xl font-medium tracking-[-0.03em] sm:text-2xl">
                      {section.title}
                    </h2>
                    <For each={section.paragraphs}>
                      {(paragraph) => (
                        <p class="text-muted-foreground text-[0.9375rem] leading-relaxed text-pretty [overflow-wrap:anywhere]">
                          <Show when={paragraph.draft}>
                            <strong class="text-foreground font-medium">
                              To be completed.
                            </strong>{" "}
                          </Show>
                          <For each={paragraph.content}>
                            {(part) =>
                              typeof part === "string" ? (
                                part
                              ) : (
                                <a
                                  class="text-foreground underline decoration-current/35 underline-offset-4 hover:decoration-current"
                                  href={part.href}
                                >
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
            </div>
          </article>
        </div>
      </Container>
    </main>
  );
}
