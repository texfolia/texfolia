import { For } from "solid-js";

export function Skeleton(props: { class?: string }) {
  return (
    <span
      aria-hidden="true"
      class={[
        "bg-foreground/10 block rounded-md motion-safe:animate-pulse",
        props.class,
      ]}
    />
  );
}

export function SkeletonLines(props: { rows?: number; visual?: boolean }) {
  return (
    <span
      aria-busy="true"
      class={[
        "grid w-full min-w-0 content-start",
        props.visual ? "py-2" : "py-3 ps-9 pe-5 text-[13px]",
      ]}
    >
      <For each={Array.from({ length: props.rows ?? 9 }, (_, i) => i)}>
        {(i) => (
          <span
            class={[
              "flex items-center",
              props.visual ? "h-[1.625em]" : "h-[1.65em]",
            ]}
          >
            <Skeleton
              class={
                ["h-[0.8em] w-3/4", "h-[0.8em] w-full", "h-[0.8em] w-1/2"][
                  i % 3
                ]
              }
            />
          </span>
        )}
      </For>
    </span>
  );
}

export function PdfSkeleton(props: {
  size?: { width: number; height: number };
}) {
  return (
    <span
      aria-busy="true"
      style={{
        "max-width": `${props.size?.width ?? 765}px`,
        "aspect-ratio": props.size
          ? `${props.size.width}/${props.size.height}`
          : "612/792",
      }}
      class="bg-background mx-auto block w-full overflow-hidden px-[10%] pt-[12%] shadow-sm"
    >
      <Skeleton class="mx-auto mb-[8%] h-4 w-2/3" />
      <Skeleton class="mb-2 h-3 w-full" />
      <Skeleton class="mb-2 h-3 w-full" />
      <Skeleton class="h-3 w-2/3" />
    </span>
  );
}

export function SkeletonRows(props: {
  rows?: number;
  detail?: boolean;
  compact?: boolean;
  outline?: boolean;
  icon?: boolean;
}) {
  return (
    <span aria-busy="true" class="grid w-full min-w-0">
      <For each={Array.from({ length: props.rows ?? 3 }, (_, i) => i)}>
        {() => (
          <span
            class={[
              "flex items-center gap-2 px-3",
              props.detail
                ? "h-[3.125rem]"
                : props.outline
                  ? "ms-3 h-[1.640625rem]"
                  : props.compact
                    ? "h-6"
                    : "h-8",
            ]}
          >
            {props.icon && <Skeleton class="size-4 shrink-0" />}
            <span class="grid flex-1 gap-1.5">
              <Skeleton class="h-3.5 w-2/3" />
              {props.detail && <Skeleton class="h-3 w-1/2" />}
            </span>
          </span>
        )}
      </For>
    </span>
  );
}

export function DockSkeleton() {
  return (
    <div
      class="grid h-full min-h-0 flex-1 grid-rows-[76fr_1px_24fr] overflow-hidden md:grid-cols-[76fr_1px_24fr] md:grid-rows-1"
      aria-label="Workspace dock"
      aria-busy="true"
    >
      <div class="min-h-0 overflow-hidden">
        <div class="flex h-10 items-center bg-(--chrome) px-3 sm:h-8">
          <Skeleton class="h-4 w-24" />
        </div>
        <div class="flex h-[41px] items-center justify-end px-2 sm:h-[38px]">
          <Skeleton class="h-7 w-32" />
        </div>
        <SkeletonLines />
      </div>
      <div class="bg-border" />
      <div class="min-h-0 overflow-hidden">
        <div class="flex h-9 items-center bg-(--chrome) px-3 sm:h-8">
          <Skeleton class="h-4 w-20" />
        </div>
        <SkeletonRows compact icon rows={2} />
      </div>
    </div>
  );
}
