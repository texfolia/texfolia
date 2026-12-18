import type { ParentProps } from "solid-js";

export function Card(props: ParentProps<{ class?: string }>) {
  return (
    <div
      class={[
        "flex min-w-0 flex-col gap-6 rounded-2xl border bg-(--card) p-6 shadow-sm",
        props.class,
      ]}
    >
      {props.children}
    </div>
  );
}
