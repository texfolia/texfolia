import type { JSX } from "@solidjs/web";
import type { ParentProps } from "solid-js";

/** A page with a sidebar beside its inset content. */
export function AppShell(
  props: ParentProps<{ sidebar: JSX.Element; class?: string }>,
) {
  return (
    <div class="bg-muted flex h-dvh overflow-hidden">
      {props.sidebar}
      <main
        class={[
          "bg-background border-border my-2 mr-2 flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border shadow-sm",
          props.class ?? "",
        ]}
      >
        {props.children}
      </main>
    </div>
  );
}
