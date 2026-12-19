import { useHead } from "@solidjs/web";
import { For, type ParentProps } from "solid-js";

import { Container } from "../components/site-section";

import marketing from "../components/site.module.css";
import styles from "./site-document.module.css";

export function SiteDocument(
  props: ParentProps<{
    title: string;
    headings: { id: string; title: string }[];
  }>,
) {
  useHead(() => [
    { tag: "title", props: { children: `${props.title} template | Texfolia` } },
    { tag: "meta", props: { name: "robots", content: "noindex, nofollow" } },
  ]);

  return (
    <main id="main" class={[marketing.site, styles.page]}>
      <Container class={styles.layout}>
        <nav class={styles.toc} aria-label="On this page">
          <p>On this page</p>
          <ul>
            <For each={props.headings}>
              {(heading) => (
                <li>
                  <a href={`#${heading.id}`} target="_self">
                    {heading.title}
                  </a>
                </li>
              )}
            </For>
          </ul>
        </nav>
        <article class={styles.document}>
          <h1 class={marketing.heroTitle}>{props.title}</h1>
          {props.children}
        </article>
      </Container>
    </main>
  );
}
