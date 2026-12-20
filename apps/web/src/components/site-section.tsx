import { ArrowRight, ArrowUpRight } from "@lucide/solid";
import { type ParentProps, Show } from "solid-js";

import { LogoMark } from "~/components/ui/logo";

import marketing from "./site.module.css";

export function Wordmark() {
  return (
    <a class={marketing.wordmark} href="/">
      <LogoMark class="size-5" />
      <span>Texfolia</span>
    </a>
  );
}

export function Container(
  props: ParentProps<{ narrow?: boolean; class?: string }>,
) {
  return (
    <div
      class={[
        props.narrow ? marketing.containerNarrow : marketing.container,
        props.class,
      ]}
    >
      {props.children}
    </div>
  );
}

export function Section(
  props: ParentProps<{
    id: string;
    title: string;
    subtitle: string;
    href: string;
    link: string;
  }>,
) {
  return (
    <section
      id={props.id}
      class="scroll-mt-20 border-t border-white/[0.06] py-20 lg:py-32"
    >
      <Container>
        <header class="mb-10 flex flex-col justify-between gap-4 sm:mb-14 lg:flex-row lg:items-end lg:gap-12">
          <div class="max-w-2xl">
            <h2 class={marketing.sectionTitle}>{props.title}</h2>
            <p class={marketing.sectionLead}>{props.subtitle}</p>
          </div>
          <a class={[marketing.textLink, "shrink-0"]} href={props.href}>
            {props.link}
            <Show
              when={props.href.startsWith("https:")}
              fallback={<ArrowRight aria-hidden="true" />}
            >
              <ArrowUpRight aria-hidden="true" />
            </Show>
          </a>
        </header>
        {props.children}
      </Container>
    </section>
  );
}
