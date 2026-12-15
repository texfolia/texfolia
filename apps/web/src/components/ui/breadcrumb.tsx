import { Slash } from "@lucide/solid";
import type { ParentProps } from "solid-js";

export function Breadcrumb(props: ParentProps<{ label: string }>) {
  return (
    <nav aria-label={props.label} class="min-w-0">
      <ol class="flex items-center text-[length:var(--ui-font-size)]">
        {props.children}
      </ol>
    </nav>
  );
}

export function BreadcrumbItem(props: ParentProps<{ class?: string }>) {
  return (
    <li class={["flex min-w-0 items-center first:*:first:hidden", props.class]}>
      <Slash
        aria-hidden="true"
        class="text-muted-foreground/60 size-3 shrink-0"
      />
      {props.children}
    </li>
  );
}
