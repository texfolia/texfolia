import { ArrowUpRight } from "@lucide/solid";
import type { ParentProps } from "solid-js";

import { LogoMark } from "~/components/ui/logo";

import marketing from "./site.module.css";

export function Wordmark() {
  return (
    <a class={marketing.wordmark} href="/">
      <LogoMark class="size-5.5" />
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
    <section id={props.id} class="scroll-mt-20 pb-20 lg:pb-28">
      <Container>
        <header class="mb-8 grid items-start gap-4 sm:mb-12 lg:grid-cols-[1.15fr_0.85fr] lg:gap-14">
          <h2 class={marketing.sectionTitle}>{props.title}</h2>
          <div class="grid justify-items-start gap-4">
            <p class={marketing.sectionSubtitle}>{props.subtitle}</p>
            <a class={marketing.textLink} href={props.href}>
              {props.link}
              <ArrowUpRight aria-hidden="true" />
            </a>
          </div>
        </header>
        {props.children}
      </Container>
    </section>
  );
}
