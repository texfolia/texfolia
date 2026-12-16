import type { JSX } from "@solidjs/web";
import { Separator } from "@ui-sdk/solid/separator";
import { Show, type ParentProps } from "solid-js";

import { LogoMark } from "~/components/ui/logo";

import marketing from "~/styles/marketing.module.css";

export function Wordmark(props: { class?: string }) {
  return (
    <a class={[marketing.wordmark, props.class]} href="/">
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
    id?: string;
    class?: string;
    divided?: boolean;
  }>,
) {
  return (
    <section id={props.id} class={[marketing.section, props.class]}>
      <Show when={props.divided}>
        <Container>
          <Separator decorative class="mb-14 sm:mb-18" />
        </Container>
      </Show>
      <Container>{props.children}</Container>
    </section>
  );
}

export function SectionHeader(props: {
  index?: string;
  label?: string;
  title: string;
  subtitle: string;
  action?: JSX.Element;
}) {
  return (
    <div class={marketing.sectionHeaderSplit}>
      <div>
        <Show when={props.index && props.label}>
          <p class={marketing.chapterIndex}>
            <span class={marketing.chapterNum}>{props.index}</span>
            <span aria-hidden="true">/</span>
            <span>{props.label}</span>
          </p>
        </Show>
        <h2 class={marketing.sectionTitle}>{props.title}</h2>
      </div>
      <div class="grid gap-4">
        <p class={marketing.sectionSubtitle}>{props.subtitle}</p>
        <Show when={props.action}>
          <div>{props.action}</div>
        </Show>
      </div>
    </div>
  );
}

function Crosshair(props: { class?: string }) {
  return (
    <svg
      viewBox="0 0 11 11"
      fill="none"
      aria-hidden="true"
      class={[marketing.crosshair, props.class]}
    >
      <path d="M5.5 0V11M0 5.5H11" stroke="currentColor" stroke-width="1" />
    </svg>
  );
}

export function ArchFrame(
  props: ParentProps<{ class?: string; rim?: boolean }>,
) {
  return (
    <div class={[marketing.archFrame, props.class]}>
      <Show when={props.rim}>
        <div class={marketing.archRim} aria-hidden="true" />
      </Show>
      <Crosshair class={marketing.crosshairTL} />
      <Crosshair class={marketing.crosshairTR} />
      <Crosshair class={marketing.crosshairBL} />
      <Crosshair class={marketing.crosshairBR} />
      {props.children}
    </div>
  );
}

export function Surface(
  props: ParentProps<{ elevated?: boolean; class?: string }>,
) {
  return (
    <div
      class={[
        props.elevated ? marketing.surfaceElevated : marketing.surface,
        props.class,
      ]}
    >
      {props.children}
    </div>
  );
}
